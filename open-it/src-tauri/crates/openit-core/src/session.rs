//! mmap 文件会话 + LRU 会话缓存
//!
//! 设计文档 §2：
//! - open 立即带回首屏（前 256KB 解码），行索引不阻塞打开
//! - 索引后台渐进建立（[`Session::advance_index`] 由调用方在后台线程反复调用）
//! - LRU 保活最近 32 个会话（标签数上限内不淘汰活跃标签；mmap 只占地址空间不占内存）

use std::collections::{HashMap, VecDeque};
use std::fs::File;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Instant;

use memmap2::Mmap;

use crate::encoding::{
    detect_encoding, utf8_safe_prefix, EncodingGuess, IncrementalDecoder, SNIFF_BYTES,
};
use crate::lines::{find_newlines, newline_width, LineIndex, LineScanMode};
use crate::protocol::{IndexProgress, LineData, SessionOpened, MAX_LINE_CHARS};
use crate::{CoreError, CoreResult};

/// 打开会话时同步建立索引 + 首屏解码的字节数（设计文档 §2：前 256KB）
pub const FIRST_PAGE_BYTES: u64 = 256 * 1024;
/// 后台索引单次推进的扫描字节数
pub const INDEX_CHUNK_BYTES: u64 = 8 * 1024 * 1024;
/// LRU 会话保活数量（32 个：标签数上限内不淘汰活跃标签）
pub const SESSION_KEEP_ALIVE: usize = 32;
/// 搜索命中预览的字符上限
pub const PREVIEW_MAX_CHARS: usize = 200;

pub struct Session {
    pub id: u64,
    pub path: PathBuf,
    pub file_name: String,
    pub size: u64,
    pub guess: EncodingGuess,
    pub scan_mode: LineScanMode,
    /// 空文件为 None（0 长度无法 mmap，空文件是合法输入）
    mmap: Option<Mmap>,
    pub index: LineIndex,
    /// open 时同步建好的首屏行（设计文档 §2：open 立即带回首屏）
    pub first_lines: Vec<LineData>,
    last_used: Instant,
}

impl Session {
    /// 常规打开：编码自动探测（BOM → UTF-8 校验 → chardetng）
    pub fn open(id: u64, path: &Path) -> CoreResult<Self> {
        Self::open_inner(id, path, None)
    }

    /// 指定编码打开（编码切换重开：chardetng 猜错的老文件刚需，设计文档 §2 坑 2）
    ///
    /// `encoding_name` 为 WHATWG label（"gb18030" / "shift_jis" / "big5" / "utf-16le" 等），
    /// 未知 label 直接报错（契约失败不静默回退探测）
    pub fn open_with_encoding(id: u64, path: &Path, encoding_name: &str) -> CoreResult<Self> {
        let enc = encoding_rs::Encoding::for_label(encoding_name.as_bytes())
            .ok_or_else(|| CoreError::UnknownEncoding(encoding_name.to_string()))?;
        Self::open_inner(id, path, Some(enc))
    }

    fn open_inner(
        id: u64,
        path: &Path,
        forced: Option<&'static encoding_rs::Encoding>,
    ) -> CoreResult<Self> {
        // 先用 metadata 判类型（Windows 上 File::open 目录行为平台相关，不依赖它）
        let meta = std::fs::metadata(path)?;
        if !meta.is_file() {
            return Err(CoreError::NotAFile(path.display().to_string()));
        }
        let file = File::open(path)?;
        let size = meta.len();
        let mmap = if size == 0 {
            None
        } else {
            Some(unsafe { Mmap::map(&file)? })
        };
        let data: &[u8] = match &mmap {
            Some(m) => &m[..],
            None => &[],
        };
        let sniff = &data[..data.len().min(SNIFF_BYTES)];
        let guess = match forced {
            Some(enc) => EncodingGuess {
                encoding: enc,
                confident: true,
                is_binary: false, // 显式编码 = 用户确认是文本
            },
            None => detect_encoding(sniff),
        };
        let scan_mode = match guess.encoding.name() {
            "UTF-16LE" => LineScanMode::Utf16Le,
            "UTF-16BE" => LineScanMode::Utf16Be,
            _ => LineScanMode::Byte,
        };
        let mut session = Self {
            id,
            path: path.to_path_buf(),
            file_name: path
                .file_name()
                .map(|s| s.to_string_lossy().into_owned())
                .unwrap_or_default(),
            size,
            guess,
            scan_mode,
            mmap,
            index: LineIndex::new(),
            first_lines: Vec::new(),
            last_used: Instant::now(),
        };
        session.first_lines = session.first_page();
        Ok(session)
    }

    /// 全文件字节（空文件为空切片）
    pub fn bytes(&self) -> &[u8] {
        match &self.mmap {
            Some(m) => &m[..],
            None => &[],
        }
    }

    pub fn line_count(&self) -> u64 {
        self.index.line_count()
    }

    pub fn touch(&mut self) {
        self.last_used = Instant::now();
    }

    pub fn last_used(&self) -> Instant {
        self.last_used
    }

    /// 解码字节段 [from, to)（from/to 均应为行边界）
    pub(crate) fn decode_range(&self, from: usize, to: usize) -> String {
        let mut dec = IncrementalDecoder::new(self.guess.encoding);
        dec.decode_chunk(&self.bytes()[from..to], true)
    }

    /// UTF-16 模式下把字节偏移修正到 code unit 对齐（偶数）
    pub(crate) fn aligned(&self, offset: usize) -> usize {
        match self.scan_mode {
            LineScanMode::Byte => offset,
            _ => offset & !1,
        }
    }

    /// 打开首屏：同步推进索引到前 256KB，解码其中的行；
    /// 首屏内没有任何换行（单行超大日志）→ 输出截断首行，绝不给空白屏
    ///
    /// 解码终点约定：停在「最后一个完整行的 `\n` 之后」或文件尾，
    /// split 后的末空段（`\n` 之后的幽灵段）一律丢弃；无 `\n` 结尾的完整尾行保留
    fn first_page(&mut self) -> Vec<LineData> {
        self.advance_index(FIRST_PAGE_BYTES);
        let data = self.bytes();
        if data.is_empty() {
            return Vec::new();
        }
        let width = newline_width(self.scan_mode) as usize;
        let cap = self.aligned((FIRST_PAGE_BYTES as usize).min(data.len()));
        let is_whole_file = cap >= data.len();
        let nls = find_newlines(&data[..cap], self.scan_mode, usize::MAX);

        if nls.is_empty() {
            // 首屏一个换行都没有：单行超大 → 截断展示（真实行长未知，truncated 交给 UI 提示 hex）
            let cut = if is_whole_file {
                data.len()
            } else {
                self.safe_cut(cap)
            };
            let text = self.decode_range(0, cut);
            let (t, over) = truncate_chars(text, MAX_LINE_CHARS);
            return vec![LineData {
                n: 0,
                text: t,
                truncated: over || !is_whole_file,
            }];
        }

        // 解码范围：整文件 → 文件尾（尾行完整保留）；部分 → 最后一个完整行的 \n 之后
        let decode_end = if is_whole_file {
            data.len()
        } else {
            nls.last().expect("nls 非空") + width
        };
        let text = self.decode_range(0, decode_end);
        let mut segs: Vec<&str> = text.split('\n').collect();
        // decode_end 停在 \n 之后 → split 的末段是幽灵空段，丢弃
        if segs.last() == Some(&"") {
            segs.pop();
        }
        segs.iter()
            .enumerate()
            .map(|(i, seg)| {
                let (t, over) = truncate_chars(
                    seg.strip_suffix('\r').unwrap_or(seg).to_string(),
                    MAX_LINE_CHARS,
                );
                LineData {
                    n: i as u64,
                    text: t,
                    truncated: over,
                }
            })
            .collect()
    }

    /// 截断展示的安全字节切点：UTF-16 对齐 / UTF-8 字符边界（GBK 半字符按契约允许 U+FFFD）
    fn safe_cut(&self, cap: usize) -> usize {
        match self.scan_mode {
            LineScanMode::Byte => utf8_safe_prefix(&self.bytes()[..cap]).len(),
            _ => cap, // cap 已对齐
        }
    }

    /// 推进后台索引扫描：从 `index.scanned_to` 吸收至多 `budget` 字节
    pub fn advance_index(&mut self, budget: u64) -> IndexProgress {
        let from = self.index.scanned_to() as usize;
        let data_len = self.bytes().len();
        let end = (from + budget as usize).min(data_len);
        let final_chunk = end == data_len;
        // 字段级 split borrow：chunk 只借 mmap，absorb 只借 index
        let session = self;
        let data: &[u8] = match &session.mmap {
            Some(m) => &m[..],
            None => &[],
        };
        session.index.absorb(
            &data[from..end],
            session.scan_mode,
            from as u64,
            final_chunk,
        );
        IndexProgress {
            session_id: session.id,
            indexed_lines: session.index.line_count(),
            done: session.index.is_done(),
        }
    }

    /// 行协议读取：`lines(startLine, count)`（行号 0-based）
    ///
    /// 行索引未覆盖到目标行时现场推进索引（与后台推进在 Mutex 下天然串行）
    pub fn read_lines(&mut self, start_line: u64, count: u64) -> Vec<LineData> {
        if count == 0 {
            return Vec::new();
        }
        while self.index.locate_hint(start_line).is_none() && !self.index.is_done() {
            self.advance_index(INDEX_CHUNK_BYTES);
        }
        let hint = match self.index.locate_hint(start_line) {
            Some(h) => h,
            None => return Vec::new(), // 越界（超出已存在行数）
        };
        let data = self.bytes();
        let width = newline_width(self.scan_mode) as usize;
        let from = hint.byte_offset as usize;
        let start_off = if hint.lines_to_scan == 0 {
            from
        } else {
            let nls = find_newlines(&data[from..], self.scan_mode, hint.lines_to_scan as usize);
            debug_assert_eq!(
                nls.len(),
                hint.lines_to_scan as usize,
                "索引已覆盖的行局部扫描必须能找到换行"
            );
            from + nls[nls.len() - 1] + width
        };
        // 从目标行起扫 count 个换行得行区间
        let nls2 = find_newlines(&data[start_off..], self.scan_mode, count as usize);
        let end_off = if nls2.len() == count as usize {
            start_off + nls2[nls2.len() - 1] // 停在第 count 个 \n 之前
        } else {
            data.len() // EOF；文件以 \n 结尾时 decode 后会出现幽灵末段，下面统一丢弃
        };
        let text = self.decode_range(start_off, end_off);
        let mut segs: Vec<&str> = text.split('\n').collect();
        if segs.last() == Some(&"") {
            segs.pop();
        }
        let mut out = Vec::with_capacity(segs.len());
        for (i, seg) in segs.iter().enumerate() {
            let (t, over) = truncate_chars(
                seg.strip_suffix('\r').unwrap_or(seg).to_string(),
                MAX_LINE_CHARS,
            );
            out.push(LineData {
                n: start_line + i as u64,
                text: t,
                truncated: over,
            });
        }
        out
    }

    /// 字节偏移 → 行号（索引未覆盖该偏移时 None，搜索跳转用）
    pub fn line_at_byte(&self, byte_offset: u64) -> Option<u64> {
        let base = self.index.line_base_at(byte_offset)?;
        let data = self.bytes();
        let from = base.byte_offset as usize;
        let target = self.aligned(byte_offset as usize).min(data.len());
        if target <= from {
            return Some(base.line);
        }
        let nls = find_newlines(&data[from..target], self.scan_mode, usize::MAX);
        Some(base.line + nls.len() as u64)
    }

    /// hex 视图数据源：读取 [offset, offset+len) 原始字节（越界自动收缩到 EOF，
    /// offset 超出文件返回空切片——空结果即「读到末尾」的契约表达）
    pub fn read_bytes(&self, offset: u64, len: u64) -> &[u8] {
        let data = self.bytes();
        let start = self.aligned((offset as usize).min(data.len()));
        let end = (start + len as usize).min(data.len());
        &data[start..end]
    }
}

/// 按字符数截断，返回 (截断文本, 是否发生截断)
pub fn truncate_chars(s: String, max: usize) -> (String, bool) {
    if s.chars().count() <= max {
        (s, false)
    } else {
        (s.chars().take(max).collect(), true)
    }
}

/// 会话管理器：LRU 保活最近 `SESSION_KEEP_ALIVE` 个会话
pub struct SessionManager {
    sessions: HashMap<u64, Arc<Mutex<Session>>>,
    order: VecDeque<u64>,
    next_id: u64,
}

impl Default for SessionManager {
    fn default() -> Self {
        Self::new()
    }
}

impl SessionManager {
    pub fn new() -> Self {
        Self {
            sessions: HashMap::new(),
            order: VecDeque::new(),
            next_id: 1,
        }
    }

    /// 打开文件会话，返回带首屏的元数据；自动淘汰最旧会话。
    /// `encoding` 传 Some(label) 时跳过探测直接按指定编码解码（编码切换重开）。
    pub fn open(&mut self, path: &Path, encoding: Option<&str>) -> CoreResult<SessionOpened> {
        let id = self.next_id;
        self.next_id += 1;
        let session = match encoding {
            Some(enc) => Session::open_with_encoding(id, path, enc)?,
            None => Session::open(id, path)?,
        };
        let opened = SessionOpened {
            session_id: id,
            path: session.path.display().to_string(),
            file_name: session.file_name.clone(),
            size: session.size,
            encoding: session.guess.encoding.name().to_string(),
            encoding_confident: session.guess.confident,
            is_binary: session.guess.is_binary,
            first_lines: session.first_lines.clone(),
            line_count: if session.index.is_done() {
                Some(session.index.line_count())
            } else {
                None
            },
        };
        let arc = Arc::new(Mutex::new(session));
        self.sessions.insert(id, arc);
        self.order.push_back(id);
        self.evict();
        Ok(opened)
    }

    /// 取会话（LRU touch：最近使用的挪到队尾）
    pub fn get(&mut self, id: u64) -> CoreResult<Arc<Mutex<Session>>> {
        let arc = self
            .sessions
            .get(&id)
            .cloned()
            .ok_or(CoreError::SessionNotFound(id))?;
        if let Some(pos) = self.order.iter().position(|&x| x == id) {
            self.order.remove(pos);
        }
        self.order.push_back(id);
        if let Ok(mut s) = arc.lock() {
            s.touch();
        }
        Ok(arc)
    }

    /// 关闭会话（munmap）。幂等语义（删除类操作）：会话不存在（如已被 LRU 淘汰）返回 false 而非报错
    pub fn close(&mut self, id: u64) -> bool {
        let removed = self.sessions.remove(&id).is_some();
        if let Some(pos) = self.order.iter().position(|&x| x == id) {
            self.order.remove(pos);
        }
        removed
    }

    fn evict(&mut self) {
        while self.sessions.len() > SESSION_KEEP_ALIVE {
            let victim = self.order.pop_front().expect("order 与 sessions 同步");
            self.sessions.remove(&victim);
        }
    }

    pub fn len(&self) -> usize {
        self.sessions.len()
    }

    pub fn is_empty(&self) -> bool {
        self.sessions.is_empty()
    }

    pub fn contains(&self, id: u64) -> bool {
        self.sessions.contains_key(&id)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::path::PathBuf;

    fn write_temp(name: &str, content: &[u8]) -> PathBuf {
        let dir = std::env::temp_dir().join("openit-core-tests");
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(name);
        let mut f = File::create(&path).unwrap();
        f.write_all(content).unwrap();
        path
    }

    fn open_session(path: &Path) -> (SessionManager, SessionOpened) {
        let mut mgr = SessionManager::new();
        let opened = mgr.open(path, None).unwrap();
        (mgr, opened)
    }

    #[test]
    fn open_utf8_small_file_first_lines() {
        let path = write_temp("sess-utf8.txt", b"one\ntwo\nthree");
        let (_mgr, opened) = open_session(&path);
        assert_eq!(opened.encoding, "UTF-8");
        assert!(opened.encoding_confident);
        assert!(!opened.is_binary);
        assert_eq!(opened.line_count, Some(3));
        let texts: Vec<&str> = opened.first_lines.iter().map(|l| l.text.as_str()).collect();
        assert_eq!(texts, vec!["one", "two", "three"]);
        assert_eq!(opened.first_lines[2].n, 2);
    }

    #[test]
    fn read_lines_middle_matches_reference() {
        // 2000 行文件：任意中段读取与「全量 split」参考实现对照
        let mut content = String::new();
        for i in 0..2000 {
            content.push_str(&format!("row-{i}-data\n"));
        }
        let path = write_temp("sess-mid.txt", content.as_bytes());
        let (mut mgr, opened) = open_session(&path);
        let arc = mgr.get(opened.session_id).unwrap();
        let mut sess = arc.lock().unwrap();
        let reference: Vec<&str> = content.trim_end_matches('\n').split('\n').collect();
        for start in [0u64, 1, 511, 512, 513, 999, 1024, 1998, 1999] {
            let lines = sess.read_lines(start, 7);
            for (i, line) in lines.iter().enumerate() {
                assert_eq!(line.n, start + i as u64, "start={start}");
                assert_eq!(
                    line.text,
                    reference[(start + i as u64) as usize],
                    "start={start}"
                );
            }
        }
        // 尾部不足 count
        let lines = sess.read_lines(1998, 100);
        assert_eq!(lines.len(), 2);
    }

    #[test]
    fn read_lines_out_of_range_returns_empty() {
        let path = write_temp("sess-range.txt", b"a\nb\n");
        let (mut mgr, opened) = open_session(&path);
        let arc = mgr.get(opened.session_id).unwrap();
        let mut sess = arc.lock().unwrap();
        assert!(sess.read_lines(2, 10).is_empty());
        assert!(sess.read_lines(999, 1).is_empty());
        assert_eq!(sess.read_lines(0, 0).len(), 0);
        assert_eq!(sess.read_lines(1, 10).len(), 1);
    }

    #[test]
    fn read_lines_truncates_overlong_line() {
        // 单行 15000 字符 → 截断到 10K + truncated 标记；短行不受影响
        let mut content = vec![b'a'; MAX_LINE_CHARS + 5000];
        content.push(b'\n');
        content.extend_from_slice(b"short\n");
        let path = write_temp("sess-long.txt", &content);
        let (mut mgr, opened) = open_session(&path);
        let arc = mgr.get(opened.session_id).unwrap();
        let mut sess = arc.lock().unwrap();
        let lines = sess.read_lines(0, 2);
        assert_eq!(lines.len(), 2);
        assert_eq!(lines[0].text.chars().count(), MAX_LINE_CHARS);
        assert!(lines[0].truncated);
        assert_eq!(lines[1].text, "short");
        assert!(!lines[1].truncated);
    }

    #[test]
    fn first_page_single_giant_line_still_shows_content() {
        // 1MB 单行日志：首屏必须给截断行而不是空白
        let mut content = vec![b'x'; 1024 * 1024];
        content.push(b'\n');
        content.extend_from_slice(b"tail");
        let path = write_temp("sess-giant.txt", &content);
        let (_mgr, opened) = open_session(&path);
        assert_eq!(opened.first_lines.len(), 1);
        assert!(opened.first_lines[0].truncated);
        assert_eq!(opened.first_lines[0].text.chars().count(), MAX_LINE_CHARS);
    }

    #[test]
    fn crlf_line_endings_stripped() {
        let path = write_temp("sess-crlf.txt", b"win1\r\nwin2\r\n");
        let (_mgr, opened) = open_session(&path);
        let texts: Vec<&str> = opened.first_lines.iter().map(|l| l.text.as_str()).collect();
        assert_eq!(texts, vec!["win1", "win2"]);
    }

    #[test]
    fn gbk_file_detected_and_decoded() {
        let (bytes, _, _) = encoding_rs::GBK.encode("标题行\n中文内容第二行\n");
        let path = write_temp("sess-gbk.txt", &bytes);
        let (_mgr, opened) = open_session(&path);
        assert_eq!(opened.encoding, "GBK");
        assert!(!opened.encoding_confident); // chardetng 猜测
        let texts: Vec<&str> = opened.first_lines.iter().map(|l| l.text.as_str()).collect();
        assert_eq!(texts, vec!["标题行", "中文内容第二行"]);
    }

    #[test]
    fn utf16le_file_detected_and_decoded() {
        let mut bytes: Vec<u8> = vec![0xFF, 0xFE];
        bytes.extend(
            "u16 line1\n行二\n"
                .encode_utf16()
                .flat_map(u16::to_le_bytes),
        );
        let path = write_temp("sess-u16.txt", &bytes);
        let (mut mgr, opened) = open_session(&path);
        assert_eq!(opened.encoding, "UTF-16LE");
        assert!(opened.encoding_confident);
        let texts: Vec<&str> = opened.first_lines.iter().map(|l| l.text.as_str()).collect();
        assert_eq!(texts, vec!["u16 line1", "行二"]);
        // read_lines 中段读取（UTF-16 索引 + 定位）
        let arc = mgr.get(opened.session_id).unwrap();
        let mut sess = arc.lock().unwrap();
        let lines = sess.read_lines(1, 5);
        assert_eq!(lines.len(), 1);
        assert_eq!(lines[0].text, "行二");
    }

    #[test]
    fn empty_file_opens_with_zero_lines() {
        let path = write_temp("sess-empty.txt", b"");
        let (mut mgr, opened) = open_session(&path);
        assert_eq!(opened.size, 0);
        assert_eq!(opened.line_count, Some(0));
        assert!(opened.first_lines.is_empty());
        let arc = mgr.get(opened.session_id).unwrap();
        let mut sess = arc.lock().unwrap();
        assert!(sess.read_lines(0, 10).is_empty());
    }

    #[test]
    fn binary_file_flags_hex_branch() {
        let mut content = vec![0x41u8; 64];
        for b in content.iter_mut().take(50) {
            *b = 0;
        }
        let path = write_temp("sess-bin.bin", &content);
        let (_mgr, opened) = open_session(&path);
        assert!(opened.is_binary);
    }

    #[test]
    fn index_advance_reports_progress_and_done() {
        // 30_000 行 ≈ 200KB < FIRST_PAGE_BYTES：open 时一次吸收即完成（line_count 已知）
        let mut content = String::new();
        for i in 0..30_000 {
            content.push_str(&format!("row{i}\n"));
        }
        let path = write_temp("sess-progress.txt", content.as_bytes());
        let (mut mgr, opened) = open_session(&path);
        assert_eq!(opened.line_count, Some(30_000));
        let arc = mgr.get(opened.session_id).unwrap();
        let mut sess = arc.lock().unwrap();
        assert!(sess.index.is_done());
        let p = sess.advance_index(INDEX_CHUNK_BYTES);
        assert!(p.done);
        assert_eq!(p.indexed_lines, 30_000);
    }

    #[test]
    fn line_count_unknown_while_index_pending() {
        // > FIRST_PAGE_BYTES 的文件：open 时索引未完成 → line_count = None（设计行为，
        // UI 显示「≥ N 行（统计中…）」），后台推进后可得
        let mut content = String::new();
        for i in 0..60_000 {
            content.push_str(&format!("row{i}-with-padding\n"));
        }
        let path = write_temp("sess-pending.txt", content.as_bytes());
        let (mut mgr, opened) = open_session(&path);
        assert_eq!(opened.line_count, None);
        let arc = mgr.get(opened.session_id).unwrap();
        let mut sess = arc.lock().unwrap();
        while !sess.index.is_done() {
            let p = sess.advance_index(INDEX_CHUNK_BYTES);
            assert!(!p.done || sess.index.line_count() == p.indexed_lines);
        }
        assert_eq!(sess.line_count(), 60_000);
    }

    #[test]
    fn read_bytes_clamps_to_eof() {
        let path = write_temp("sess-bytes.txt", b"abcdef");
        let (mut mgr, opened) = open_session(&path);
        let arc = mgr.get(opened.session_id).unwrap();
        let sess = arc.lock().unwrap();
        assert_eq!(sess.read_bytes(0, 3), b"abc");
        assert_eq!(sess.read_bytes(4, 100), b"ef"); // 越界收缩
        assert_eq!(sess.read_bytes(6, 10), b""); // offset==size → 空
        assert_eq!(sess.read_bytes(999, 10), b""); // 越界 → 空
    }

    #[test]
    fn open_with_explicit_encoding_overrides_detection() {
        // GBK 内容但用户显式指定 UTF-8 → 按指定编码解码（乱码是契约，UI 提供切回）
        let (bytes, _, _) = encoding_rs::GBK.encode("标题行\n中文内容第二行\n");
        let path = write_temp("sess-force-utf8.txt", &bytes);
        let mut mgr = SessionManager::new();
        let opened = mgr.open(&path, Some("utf-8")).unwrap();
        assert_eq!(opened.encoding, "UTF-8");
        assert!(opened.encoding_confident);
        assert_ne!(opened.first_lines[0].text, "标题行"); // 已乱码
    }

    #[test]
    fn open_with_explicit_gbk_fixes_wrong_detection() {
        // chardetng 猜错场景：短 ASCII+中文混合文件被猜成别的编码，显式 GBK 修正
        let (bytes, _, _) = encoding_rs::GBK.encode("log level=INFO msg=采集完成 ok\n");
        let path = write_temp("sess-force-gbk.txt", &bytes);
        let mut mgr = SessionManager::new();
        let opened = mgr.open(&path, Some("gb18030")).unwrap();
        assert_eq!(opened.encoding, "gb18030"); // encoding_rs 规范名（WHATWG）小写，展示层美化
        assert_eq!(opened.first_lines[0].text, "log level=INFO msg=采集完成 ok");
    }

    #[test]
    fn open_with_unknown_encoding_fails() {
        let path = write_temp("sess-bad-enc.txt", b"data\n");
        let mut mgr = SessionManager::new();
        let err = mgr.open(&path, Some("not-a-real-encoding")).unwrap_err();
        assert!(matches!(err, CoreError::UnknownEncoding(_)));
    }

    #[test]
    fn open_with_utf16le_explicit_sets_scan_mode() {
        // 无 BOM 的 UTF-16 文件：常规 open 会判 binary；显式编码后按文本处理
        let bytes: Vec<u8> = "行一\n行二\n"
            .encode_utf16()
            .flat_map(u16::to_le_bytes)
            .collect();
        let path = write_temp("sess-force-u16.txt", &bytes);
        let mut mgr2 = SessionManager::new();
        let opened2 = mgr2.open(&path, Some("utf-16le")).unwrap();
        assert!(!opened2.is_binary);
        assert_eq!(opened2.encoding, "UTF-16LE");
        let texts: Vec<&str> = opened2
            .first_lines
            .iter()
            .map(|l| l.text.as_str())
            .collect();
        assert_eq!(texts, vec!["行一", "行二"]);
    }

    #[test]
    fn lru_evicts_oldest_beyond_keep_alive() {
        let dir = std::env::temp_dir().join("openit-core-tests");
        std::fs::create_dir_all(&dir).unwrap();
        let mut ids = Vec::new();
        let mut mgr = SessionManager::new();
        for i in 0..(SESSION_KEEP_ALIVE as u64 + 1) {
            let p = dir.join(format!("lru-{i}.txt"));
            let mut f = File::create(&p).unwrap();
            f.write_all(format!("content {i}\n").as_bytes()).unwrap();
            let opened = mgr.open(&p, None).unwrap();
            ids.push(opened.session_id);
        }
        // keep-alive+1 个文件 → 第 1 个被淘汰
        assert_eq!(mgr.len(), SESSION_KEEP_ALIVE);
        assert!(!mgr.contains(ids[0]));
        for id in &ids[1..] {
            assert!(mgr.contains(*id));
        }
    }

    #[test]
    fn close_is_idempotent() {
        let path = write_temp(
            "sess-close.txt",
            b"x
",
        );
        let (mut mgr, opened) = open_session(&path);
        let id = opened.session_id;
        assert!(mgr.contains(id));
        assert!(mgr.close(id)); // 首次关闭返回 true
        assert!(!mgr.contains(id));
        assert!(!mgr.close(id)); // 幂等：已关返回 false，不报错
        assert!(mgr.get(id).is_err());
    }

    #[test]
    fn open_directory_is_not_a_file_error() {
        let dir = tempfile::tempdir().unwrap();
        let mut mgr = SessionManager::new();
        let err = mgr.open(dir.path(), None).unwrap_err();
        assert!(matches!(err, CoreError::NotAFile(_)));
    }

    #[test]
    fn utf16_index_never_misaligned_across_chunks() {
        // 中文内容（code unit 含 0x0A 字节）分块吸收 vs 一次性吸收一致
        let text = "内容A0x0A测试\n数据行第二\n第三行结束无换行";
        let mut bytes: Vec<u8> = vec![0xFF, 0xFE];
        bytes.extend(text.encode_utf16().flat_map(u16::to_le_bytes));
        let path = write_temp("sess-u16-chunk.txt", &bytes);
        let (mut mgr, opened) = open_session(&path);
        let arc = mgr.get(opened.session_id).unwrap();
        let mut sess = arc.lock().unwrap();
        // 逐块推进（8 字节块，强制奇偶交错边界）到扫完
        loop {
            let p = sess.advance_index(8);
            if p.done {
                break;
            }
        }
        let expected = 3; // 三个 \n 分出 3 行（最后无换行）
        assert_eq!(sess.line_count(), expected);
        assert_eq!(opened.file_name, "sess-u16-chunk.txt");
        // 任意行读取与首屏对照
        let l1 = sess.read_lines(0, 3);
        assert_eq!(l1.len(), 3);
        assert_eq!(l1[0].text, "内容A0x0A测试");
        assert_eq!(l1[2].text, "第三行结束无换行");
    }
}
