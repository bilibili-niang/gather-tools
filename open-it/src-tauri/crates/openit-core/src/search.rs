//! 流式全文搜索（设计文档 §6：字节在 mmap 里，GB 级秒级）
//!
//! - aho-corasick 单模式 `ascii_case_insensitive`：ASCII 大小写不敏感，
//!   haystack 零复制；非 ASCII（中文等）精确匹配（不做 Unicode 折叠）
//! - UTF-16 模式把查询转成 code unit 字节再匹配——ASCII 字母的大小写差异
//!   只落在单个字节上，字节级 CI 折叠对 LE/BE 同样正确
//! - 分块推进（`budget` 字节/轮），跨块重叠回退防漏匹配
//! - 查询串按会话编码转码：GBK 文件搜中文、UTF-16 文件搜任意文本都正确

use aho_corasick::AhoCorasick;

use crate::lines::{find_newlines, LineScanMode};
use crate::protocol::{SearchHit, SearchResult};
use crate::session::{truncate_chars, Session, PREVIEW_MAX_CHARS};

/// 搜索游标：已扫过的字节线（跨轮携带）
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SearchCursor {
    pub pos: u64,
}

impl Default for SearchCursor {
    fn default() -> Self {
        Self::new()
    }
}

impl SearchCursor {
    pub fn new() -> Self {
        Self { pos: 0 }
    }
}

/// 预览回扫行首的窗口大小
const PREVIEW_BACK_BYTES: usize = 4096;

impl Session {
    /// 把查询串按会话编码转码为匹配字节
    fn encode_query(&self, query: &str) -> Vec<u8> {
        match self.scan_mode {
            LineScanMode::Byte => self.guess.encoding.encode(query).0.into_owned(),
            LineScanMode::Utf16Le => utf16_bytes(query, true),
            LineScanMode::Utf16Be => utf16_bytes(query, false),
        }
    }

    /// 流式搜索一轮：从 `cursor.pos` 起至多扫 `budget` 字节，命中至多 `max_hits` 个。
    /// 反复调用直到 `done == true`。
    pub fn search(
        &self,
        query: &str,
        cursor: &mut SearchCursor,
        budget: u64,
        max_hits: usize,
    ) -> SearchResult {
        let data = self.bytes();
        let size = data.len() as u64;
        let q = self.encode_query(query);
        let qlen = q.len() as u64;
        if qlen == 0 {
            return SearchResult {
                hits: Vec::new(),
                scanned_to: cursor.pos,
                done: true,
            };
        }
        if cursor.pos >= size {
            return SearchResult {
                hits: Vec::new(),
                scanned_to: cursor.pos,
                done: true,
            };
        }
        let matcher = AhoCorasick::builder()
            .ascii_case_insensitive(true)
            .build(std::iter::once(q.as_slice()))
            .expect("单模式 aho-corasick 构建不会失败");
        // 窗口带 qlen-1 重叠回退：跨块边界的匹配不漏；上一轮已报的命中（< cursor.pos）过滤掉
        let overlap = (qlen - 1).min(cursor.pos);
        let window_start = cursor.pos - overlap;
        let window_end = (cursor.pos + budget).min(size);
        let hay = &data[window_start as usize..window_end as usize];

        let mut hits = Vec::new();
        let mut last_off: Option<u64> = None;
        let mut quota_reached = false;
        for m in matcher.find_iter(hay) {
            let off = window_start + m.start() as u64;
            if off < cursor.pos {
                continue; // 重叠区上一轮已报
            }
            if hits.len() >= max_hits {
                quota_reached = true;
                break;
            }
            hits.push(self.build_hit(off));
            last_off = Some(off);
        }
        // 配额打满 → 游标停在最后已报命中之后（+1），剩余命中下一轮继续；
        // 否则推进到窗口尾。否则配额截断会把窗口内未报的命中永远丢掉。
        cursor.pos = match (quota_reached, last_off) {
            (true, Some(off)) => off + 1,
            _ => window_end,
        };
        SearchResult {
            hits,
            scanned_to: cursor.pos,
            done: cursor.pos >= size,
        }
    }

    /// 命中 → (行号, 预览)
    fn build_hit(&self, byte_offset: u64) -> SearchHit {
        let line = self.line_at_byte(byte_offset);
        let data = self.bytes();
        let hit = byte_offset as usize;
        // 回扫行首（UTF-16 对齐；窗口 4KB，超长行预览只取命中附近）
        let back_limit = self.aligned(hit.saturating_sub(PREVIEW_BACK_BYTES));
        let line_start = match self.scan_mode {
            LineScanMode::Byte => memchr::memrchr(b'\n', &data[back_limit..hit])
                .map(|i| back_limit + i + 1)
                .unwrap_or(back_limit),
            LineScanMode::Utf16Le => utf16_memrchr(&data[back_limit..hit], true)
                .map(|i| back_limit + i + 2)
                .unwrap_or(back_limit),
            LineScanMode::Utf16Be => utf16_memrchr(&data[back_limit..hit], false)
                .map(|i| back_limit + i + 2)
                .unwrap_or(back_limit),
        };
        // 行尾：命中后第一个换行（不含）或窗口上限
        let fwd_limit = self.aligned((hit + PREVIEW_BACK_BYTES).min(data.len()));
        let line_end = find_newlines(&data[hit..fwd_limit], self.scan_mode, 1)
            .first()
            .map(|&i| hit + i)
            .unwrap_or(fwd_limit);
        let text = self.decode_range(line_start, line_end);
        let (preview, _) = truncate_chars(text, PREVIEW_MAX_CHARS);
        SearchHit {
            line,
            byte_offset,
            preview,
        }
    }
}

fn utf16_bytes(s: &str, little_endian: bool) -> Vec<u8> {
    s.encode_utf16()
        .flat_map(|u| {
            if little_endian {
                u.to_le_bytes()
            } else {
                u.to_be_bytes()
            }
        })
        .collect()
}

/// 从后往前按 code unit 对齐找 `\n`（返回相对偏移）
fn utf16_memrchr(data: &[u8], little_endian: bool) -> Option<usize> {
    let mut i = data.len() & !1;
    while i >= 2 {
        let pair = if little_endian {
            (data[i - 2], data[i - 1])
        } else {
            (data[i - 1], data[i - 2])
        };
        if pair == (0x0A, 0x00) {
            return Some(i - 2);
        }
        i -= 2;
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::session::SessionManager;
    use std::io::Write;
    use std::path::PathBuf;

    fn write_temp(name: &str, content: &[u8]) -> PathBuf {
        let dir = std::env::temp_dir().join("openit-core-tests");
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(name);
        let mut f = std::fs::File::create(&path).unwrap();
        f.write_all(content).unwrap();
        path
    }

    #[test]
    fn search_basic_hits_with_lines() {
        let content = "alpha\nERROR something\nbeta\nerror again\ngamma\n";
        let path = write_temp("search-basic.txt", content.as_bytes());
        let mut mgr = SessionManager::new();
        let opened = mgr.open(&path, None).unwrap();
        let sess = mgr.get(opened.session_id).unwrap();
        let sess = sess.lock().unwrap();
        let mut cur = SearchCursor::new();
        let r = sess.search("error", &mut cur, 1024, 100);
        assert!(r.done);
        assert_eq!(r.hits.len(), 2);
        assert_eq!(r.hits[0].line, Some(1));
        assert_eq!(r.hits[0].preview, "ERROR something");
        assert_eq!(r.hits[1].line, Some(3));
        assert_eq!(r.hits[1].preview, "error again");
    }

    #[test]
    fn search_case_insensitive_ascii() {
        let path = write_temp("search-case.txt", b"Foo\nFOO\nfoo\nfOo\n");
        let mut mgr = SessionManager::new();
        let opened = mgr.open(&path, None).unwrap();
        let sess = mgr.get(opened.session_id).unwrap();
        let sess = sess.lock().unwrap();
        let mut cur = SearchCursor::new();
        let r = sess.search("fOo", &mut cur, 1024, 100);
        assert_eq!(r.hits.len(), 4);
        assert!(r.done);
        // 四种大小写形态全部命中
        let previews: Vec<&str> = r.hits.iter().map(|h| h.preview.as_str()).collect();
        assert_eq!(previews, vec!["Foo", "FOO", "foo", "fOo"]);
    }

    #[test]
    fn search_streaming_no_miss_no_dup() {
        // 大文件多轮扫描：1MB 文本里散布命中，budget 64KB 分轮
        let mut content = String::new();
        let mut expect_lines = Vec::new();
        for i in 0..40_000 {
            if i % 997 == 0 {
                expect_lines.push(i);
                content.push_str(&format!("line{i} HITMARK tail\n"));
            } else {
                content.push_str(&format!("line{i} filler padding text here\n"));
            }
        }
        let path = write_temp("search-stream.txt", content.as_bytes());
        let mut mgr = SessionManager::new();
        let opened = mgr.open(&path, None).unwrap();
        let sess = mgr.get(opened.session_id).unwrap();
        let mut sess = sess.lock().unwrap();
        // 推满索引，保证每个命中的行号可得（实际使用中由后台推进 / 搜索前等待完成）
        while !sess.index.is_done() {
            sess.advance_index(crate::session::INDEX_CHUNK_BYTES);
        }
        let mut cur = SearchCursor::new();
        let mut all = Vec::new();
        loop {
            let r = sess.search("HITMARK", &mut cur, 64 * 1024, 1000);
            all.extend(r.hits.iter().filter_map(|h| h.line));
            if r.done {
                break;
            }
        }
        assert_eq!(all, expect_lines, "流式扫描的命中行号必须与预期完全一致");
    }

    #[test]
    fn search_max_hits_pauses_and_resumes() {
        let content = "x\nhit\nhit\nhit\nhit\n";
        let path = write_temp("search-cap.txt", content.as_bytes());
        let mut mgr = SessionManager::new();
        let opened = mgr.open(&path, None).unwrap();
        let sess = mgr.get(opened.session_id).unwrap();
        let sess = sess.lock().unwrap();
        let mut cur = SearchCursor::new();
        let r1 = sess.search("hit", &mut cur, 1024, 2);
        assert_eq!(r1.hits.len(), 2);
        let r2 = sess.search("hit", &mut cur, 1024, 100);
        assert_eq!(r2.hits.len(), 2);
        assert!(r2.done);
        let mut lines: Vec<u64> = [r1.hits, r2.hits]
            .concat()
            .iter()
            .filter_map(|h| h.line)
            .collect();
        lines.sort_unstable();
        assert_eq!(lines, vec![1, 2, 3, 4]);
    }

    #[test]
    fn search_utf16le_cjk() {
        let mut bytes: Vec<u8> = vec![0xFF, 0xFE]; // BOM
        let text = "第一行\n这是关键内容 MARK\n第三行\n";
        bytes.extend(text.encode_utf16().flat_map(u16::to_le_bytes));
        let path = write_temp("search-u16.txt", &bytes);
        let mut mgr = SessionManager::new();
        let opened = mgr.open(&path, None).unwrap();
        assert_eq!(opened.encoding, "UTF-16LE");
        let sess = mgr.get(opened.session_id).unwrap();
        let sess = sess.lock().unwrap();
        let mut cur = SearchCursor::new();
        let r = sess.search("关键内容", &mut cur, 1024, 100);
        assert_eq!(r.hits.len(), 1);
        assert_eq!(r.hits[0].line, Some(1));
        assert_eq!(r.hits[0].preview, "这是关键内容 MARK");
    }

    #[test]
    fn search_gbk_cjk() {
        // GBK 编码的中文内容（手工构造：中=D6D0 文=CEC4）
        let (content, _, _) = encoding_rs::GBK.encode("第一行\n目标关键词在这里\n第三行\n");
        let path = write_temp("search-gbk.txt", &content);
        let mut mgr = SessionManager::new();
        let opened = mgr.open(&path, None).unwrap();
        assert_eq!(opened.encoding, "GBK");
        let sess = mgr.get(opened.session_id).unwrap();
        let sess = sess.lock().unwrap();
        let mut cur = SearchCursor::new();
        let r = sess.search("关键词", &mut cur, 1024, 100);
        assert_eq!(r.hits.len(), 1);
        assert_eq!(r.hits[0].line, Some(1));
        assert_eq!(r.hits[0].preview, "目标关键词在这里");
    }

    #[test]
    fn search_no_match_done() {
        let path = write_temp("search-none.txt", b"nothing here\n");
        let mut mgr = SessionManager::new();
        let opened = mgr.open(&path, None).unwrap();
        let sess = mgr.get(opened.session_id).unwrap();
        let sess = sess.lock().unwrap();
        let mut cur = SearchCursor::new();
        let r = sess.search("absent", &mut cur, 1024, 100);
        assert!(r.done);
        assert!(r.hits.is_empty());
        assert_eq!(r.scanned_to, 13);
    }

    #[test]
    fn search_empty_query_is_immediately_done() {
        let path = write_temp("search-empty.txt", b"data\n");
        let mut mgr = SessionManager::new();
        let opened = mgr.open(&path, None).unwrap();
        let sess = mgr.get(opened.session_id).unwrap();
        let sess = sess.lock().unwrap();
        let mut cur = SearchCursor::new();
        let r = sess.search("", &mut cur, 1024, 100);
        assert!(r.done);
        assert!(r.hits.is_empty());
    }

    #[test]
    fn search_hit_line_consistent_with_line_at_byte() {
        let content = "aaa\nbbb TARGET\nccc\n";
        let path = write_temp("search-consistent.txt", content.as_bytes());
        let mut mgr = SessionManager::new();
        let opened = mgr.open(&path, None).unwrap();
        let sess = mgr.get(opened.session_id).unwrap();
        let sess = sess.lock().unwrap();
        let mut cur = SearchCursor::new();
        let r = sess.search("TARGET", &mut cur, 1024, 100);
        assert_eq!(r.hits.len(), 1);
        let off = r.hits[0].byte_offset;
        assert_eq!(r.hits[0].line, Some(1));
        assert_eq!(sess.line_at_byte(off), Some(1));
    }
}
