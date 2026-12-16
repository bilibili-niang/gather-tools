//! 稀疏行索引：每 512 行存一个字节偏移检查点（设计文档 §2）
//!
//! - 后台渐进建立（`absorb` 分块吸收），不阻塞打开
//! - 定位 = 二分最近检查点 + 局部扫描（[`LineIndex::locate_hint`] 给出起点，
//!   局部扫描由持有 mmap 的 session 层执行）
//! - UTF-16 按完整 code unit 对齐扫换行符，避免把多字节字符的低字节误判为 `\n`
//!   （设计文档 §2 编码坑 1）

use memchr::memchr;

/// 每 512 行存一个检查点
pub const CHECKPOINT_LINES: u64 = 512;

/// 换行扫描模式（由会话编码探测结果决定）
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LineScanMode {
    /// UTF-8 / GBK / Latin 系：`\n` 单字节，且不可能是多字节字符组成部分
    Byte,
    /// UTF-16LE：`\n` = 0x0A 0x00（code unit 对齐）
    Utf16Le,
    /// UTF-16BE：`\n` = 0x00 0x0A（code unit 对齐）
    Utf16Be,
}

/// `locate` 的返回：从该字节偏移起，局部扫过 `lines_to_scan` 个换行即达目标行
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct LocateHint {
    pub byte_offset: u64,
    pub lines_to_scan: u64,
}

/// `line_base_at` 的返回：≤ 指定字节偏移的最近检查点对应（行号, 偏移）
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct LineBase {
    pub line: u64,
    pub byte_offset: u64,
}

/// 换行符宽度（字节）
pub fn newline_width(mode: LineScanMode) -> u64 {
    match mode {
        LineScanMode::Byte => 1,
        LineScanMode::Utf16Le | LineScanMode::Utf16Be => 2,
    }
}

/// 在 chunk 内找换行符的相对字节偏移（最多 `max` 个，`max` 传 usize::MAX 找全部）
///
/// Byte 模式单字节 memchr；UTF-16 模式按完整 code unit 对齐扫，
/// 避免把多字节字符的低/高字节误判为 `\n`
pub fn find_newlines(chunk: &[u8], mode: LineScanMode, max: usize) -> Vec<usize> {
    match mode {
        LineScanMode::Byte => {
            let mut out = Vec::new();
            let mut pos = 0usize;
            while out.len() < max {
                match memchr(b'\n', &chunk[pos..]) {
                    Some(i) => {
                        out.push(pos + i);
                        pos += i + 1;
                    }
                    None => break,
                }
            }
            out
        }
        LineScanMode::Utf16Le => find_newlines_utf16(chunk, max, true),
        LineScanMode::Utf16Be => find_newlines_utf16(chunk, max, false),
    }
}

fn find_newlines_utf16(chunk: &[u8], max: usize, little_endian: bool) -> Vec<usize> {
    let mut out = Vec::new();
    let mut i = 0usize;
    while i + 2 <= chunk.len() && out.len() < max {
        let pair = if little_endian {
            (chunk[i], chunk[i + 1])
        } else {
            (chunk[i + 1], chunk[i])
        };
        if pair == (0x0A, 0x00) {
            out.push(i);
        }
        i += 2;
    }
    out
}

#[derive(Debug, Clone)]
pub struct LineIndex {
    /// checkpoints[i] = 第 i*CHECKPOINT_LINES 行的起始字节偏移；checkpoints[0] = 0
    checkpoints: Vec<u64>,
    /// 已吸收扫描的字节游标
    scanned_to: u64,
    /// 已见到的行数（第一行恒算 1；空文件为 0）
    line_count: u64,
    /// 是否已扫到 EOF
    done: bool,
}

impl Default for LineIndex {
    fn default() -> Self {
        Self::new()
    }
}

impl LineIndex {
    pub fn new() -> Self {
        Self {
            checkpoints: vec![0],
            scanned_to: 0,
            line_count: 0,
            done: false,
        }
    }

    /// 渐进吸收一段扫描结果：`chunk` 对应文件 `[chunk_start, chunk_start + chunk.len())`
    /// （调用方保证 `chunk_start == self.scanned_to`），`final_chunk` 标记扫到 EOF
    ///
    /// 行数语义：非空文件至少 1 行；`\n` 开启下一行，但**文件末尾的 `\n` 不产生幽灵空行**
    /// （"a\nb\n" = 2 行，"a\nb\nc" = 3 行）
    pub fn absorb(
        &mut self,
        chunk: &[u8],
        mode: LineScanMode,
        chunk_start: u64,
        final_chunk: bool,
    ) {
        debug_assert_eq!(chunk_start, self.scanned_to, "absorb 必须从上次游标处继续");
        if self.line_count == 0 && !chunk.is_empty() {
            // 非空文件的第一行从这里开始计数（空文件行数恒 0）
            self.line_count = 1;
        }
        let width = newline_width(mode);
        let chunk_len = chunk.len() as u64;
        for rel in find_newlines(chunk, mode, usize::MAX) {
            let nl_end = rel as u64 + width;
            // 该 \n 恰好是文件最后一个字节 → 不开启新行（中间块 / 非末位的 \n 必然后面还有字节）
            let ghost_line = final_chunk && nl_end == chunk_len;
            if !ghost_line {
                self.push_next_line(chunk_start + nl_end);
            }
        }
        self.scanned_to = chunk_start + chunk_len;
        if final_chunk {
            self.done = true;
        }
    }

    fn push_next_line(&mut self, next_line_start: u64) {
        self.line_count += 1;
        if (self.line_count - 1).is_multiple_of(CHECKPOINT_LINES) {
            self.checkpoints.push(next_line_start);
        }
    }

    /// 行号 → 定位提示；行索引未覆盖该行时返回 None
    pub fn locate_hint(&self, line_no: u64) -> Option<LocateHint> {
        if line_no >= self.line_count {
            return None;
        }
        if line_no == 0 {
            return Some(LocateHint {
                byte_offset: 0,
                lines_to_scan: 0,
            });
        }
        let k = (line_no / CHECKPOINT_LINES) as usize;
        debug_assert!(k < self.checkpoints.len(), "检查点必须已建到目标行");
        Some(LocateHint {
            byte_offset: self.checkpoints[k],
            lines_to_scan: line_no % CHECKPOINT_LINES,
        })
    }

    /// 字节偏移 → 最近的检查点基线（行号, 偏移）；精确行号由 session 层从基线局部扫出
    pub fn line_base_at(&self, byte_offset: u64) -> Option<LineBase> {
        if byte_offset >= self.scanned_to {
            return None;
        }
        let k = match self.checkpoints.binary_search(&byte_offset) {
            Ok(i) => i,
            Err(i) => i.saturating_sub(1),
        };
        Some(LineBase {
            line: k as u64 * CHECKPOINT_LINES,
            byte_offset: self.checkpoints[k],
        })
    }

    /// 已索引行数（第一行恒算 1，空文件为 0）
    pub fn line_count(&self) -> u64 {
        self.line_count
    }

    pub fn scanned_to(&self) -> u64 {
        self.scanned_to
    }

    pub fn is_done(&self) -> bool {
        self.done
    }

    pub fn checkpoint_count(&self) -> usize {
        self.checkpoints.len()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 构造 n 行定长文本（每行 "l%04d\n" 恒 6 字节），返回 (内容, 行起始偏移表)
    fn build_lines(n: u64, _line_len: usize) -> (Vec<u8>, Vec<u64>) {
        let mut data = Vec::new();
        let mut starts = Vec::new();
        for i in 0..n {
            starts.push(data.len() as u64);
            data.extend_from_slice(format!("l{:04}", i % 10_000).as_bytes());
            data.push(b'\n');
        }
        (data, starts)
    }

    #[test]
    fn single_line_without_trailing_newline() {
        let mut idx = LineIndex::new();
        idx.absorb(b"hello", LineScanMode::Byte, 0, true);
        assert_eq!(idx.line_count(), 1);
        assert!(idx.is_done());
        assert_eq!(
            idx.locate_hint(0),
            Some(LocateHint {
                byte_offset: 0,
                lines_to_scan: 0
            })
        );
        assert_eq!(idx.locate_hint(1), None);
    }

    #[test]
    fn trailing_newline_is_no_ghost_line() {
        // "a\nb\n" = 2 行（末尾 \n 不开新行）；"a\nb\nc" = 3 行
        let mut idx = LineIndex::new();
        idx.absorb(b"a\nb\n", LineScanMode::Byte, 0, true);
        assert_eq!(idx.line_count(), 2);
        let mut idx = LineIndex::new();
        idx.absorb(b"a\nb\nc", LineScanMode::Byte, 0, true);
        assert_eq!(idx.line_count(), 3);
        let mut idx = LineIndex::new();
        idx.absorb(b"a\n", LineScanMode::Byte, 0, true);
        assert_eq!(idx.line_count(), 1);
    }

    #[test]
    fn empty_file_has_zero_lines() {
        let mut idx = LineIndex::new();
        idx.absorb(&[], LineScanMode::Byte, 0, true);
        assert_eq!(idx.line_count(), 0);
        assert!(idx.is_done());
        assert_eq!(idx.locate_hint(0), None);
    }

    #[test]
    fn locate_exact_offsets() {
        let (data, starts) = build_lines(1000, 6);
        let mut idx = LineIndex::new();
        idx.absorb(&data, LineScanMode::Byte, 0, true);
        assert_eq!(idx.line_count(), 1000);
        for (n, &s) in starts.iter().enumerate().take(1000) {
            let hint = idx.locate_hint(n as u64).expect("行已索引");
            let k = (n as u64) / CHECKPOINT_LINES;
            // 起点 = 该检查点行的起始偏移，剩余 = 与目标行的距离
            assert_eq!(
                hint.byte_offset,
                starts[(k * CHECKPOINT_LINES) as usize],
                "line {n}"
            );
            assert_eq!(
                hint.lines_to_scan,
                (n as u64) % CHECKPOINT_LINES,
                "line {n}"
            );
            if (n as u64) % CHECKPOINT_LINES == 0 {
                assert_eq!(hint.byte_offset, s, "检查点行必须精确: line {n}");
            }
        }
        assert_eq!(idx.locate_hint(1000), None);
    }

    #[test]
    fn checkpoints_every_512_lines() {
        let (data, _) = build_lines(2000, 6);
        let mut idx = LineIndex::new();
        idx.absorb(&data, LineScanMode::Byte, 0, true);
        // 2000 行 → checkpoints[0..=3]（0/512/1024/1536 行）
        assert_eq!(idx.checkpoint_count(), 4);
        assert_eq!(idx.line_count(), 2000);
    }

    #[test]
    fn incremental_absorb_equals_single_absorb() {
        let (data, _) = build_lines(1500, 12);
        // 一次性
        let mut all = LineIndex::new();
        all.absorb(&data, LineScanMode::Byte, 0, true);
        // 分块（7 块，块边界任意）
        let mut inc = LineIndex::new();
        let mut pos = 0usize;
        let chunk = 577;
        while pos < data.len() {
            let end = (pos + chunk).min(data.len());
            let final_chunk = end == data.len();
            inc.absorb(&data[pos..end], LineScanMode::Byte, pos as u64, final_chunk);
            pos = end;
        }
        assert_eq!(inc.line_count(), all.line_count);
        assert_eq!(inc.checkpoint_count(), all.checkpoint_count());
        assert!(inc.is_done() && all.is_done());
        for n in [0, 1, 511, 512, 513, 1023, 1499] {
            assert_eq!(inc.locate_hint(n), all.locate_hint(n), "line {n}");
        }
    }

    #[test]
    fn crlf_counts_one_line() {
        let mut idx = LineIndex::new();
        idx.absorb(b"a\r\nb\r\n", LineScanMode::Byte, 0, true);
        assert_eq!(idx.line_count(), 2);
    }

    #[test]
    fn utf16le_newline_scan_is_codeunit_aligned() {
        // "中a\nb" UTF-16LE：'中'=4E2D → 2D 4E（低字节 2D 不是 0A 但
        // 关键验证是：任意汉字低/高字节含 0A 不误切。'世'=4E16 → 16 4E；
        // 构造一个高/低字节含 0A 的字符：U+0A0A？'ଊ'。U+610A → 0A 61（LE 低字节 0A!）
        // '愊' U+610A LE 字节序 = 0A 61 —— 若不按对齐扫，单字节 memchr(0x0A) 会误切
        let s = "愊愊\nb"; // U+610A 的 LE 编码首字节就是 0x0A
        let bytes: Vec<u8> = s.encode_utf16().flat_map(u16::to_le_bytes).collect();
        let mut idx = LineIndex::new();
        idx.absorb(&bytes, LineScanMode::Utf16Le, 0, true);
        // 只有真正的 '\n'（0A 00）算换行 → 2 行
        assert_eq!(idx.line_count(), 2);
    }

    #[test]
    fn utf16be_newline_scan() {
        let s = "a\nb\n";
        let bytes: Vec<u8> = s.encode_utf16().flat_map(u16::to_be_bytes).collect();
        let mut idx = LineIndex::new();
        idx.absorb(&bytes, LineScanMode::Utf16Be, 0, true);
        assert_eq!(idx.line_count(), 2); // a / b（末尾 \n 不产生幽灵行）
    }

    #[test]
    fn utf16_incremental_absorb_keeps_alignment() {
        // 分块边界落在 code unit 中间也不得错位（absorb 按调用保证 2 对齐的块边界）
        let s = "hello\n世界\nabc";
        let bytes: Vec<u8> = s.encode_utf16().flat_map(u16::to_le_bytes).collect();
        let mut inc = LineIndex::new();
        let mut pos = 0usize;
        let chunk = 8; // 偶数块，模拟按 2 对齐扫描
        while pos < bytes.len() {
            let end = ((pos + chunk) / 2 * 2).min(bytes.len());
            let final_chunk = end == bytes.len();
            inc.absorb(
                &bytes[pos..end],
                LineScanMode::Utf16Le,
                pos as u64,
                final_chunk,
            );
            pos = end;
        }
        let mut all = LineIndex::new();
        all.absorb(&bytes, LineScanMode::Utf16Le, 0, true);
        assert_eq!(inc.line_count(), all.line_count);
        assert_eq!(inc.locate_hint(1), all.locate_hint(1));
    }

    #[test]
    fn line_base_at_binary_search() {
        let (data, starts) = build_lines(1200, 6);
        let mut idx = LineIndex::new();
        idx.absorb(&data, LineScanMode::Byte, 0, true);
        // 检查点行 512 的偏移 = starts[512]；越过它 3 字节仍归 512 行
        let base = idx.line_base_at(starts[512] + 3).unwrap();
        assert_eq!(base.line, 512);
        assert_eq!(base.byte_offset, starts[512]);
        // 未覆盖区域
        assert_eq!(idx.line_base_at(u64::MAX), None);
        // 0 号检查点
        let base = idx.line_base_at(5).unwrap();
        assert_eq!(base.line, 0);
        assert_eq!(base.byte_offset, 0);
    }
}
