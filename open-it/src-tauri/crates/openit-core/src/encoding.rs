//! 编码探测（BOM → UTF-8 严格校验 → chardetng 猜测）+ 增量解码
//!
//! 设计文档 §2 两个坑的对应实现：
//! 1. 跨块断字 → [`IncrementalDecoder`] 用 encoding_rs Decoder 携带跨块状态
//! 2. 非法字节 → 替换 U+FFFD 并标记 imperfect（UI 提供编码切换重开）

use chardetng::EncodingDetector;
use encoding_rs::{Decoder, Encoding};

/// 探测时读取的首屏字节数
pub const SNIFF_BYTES: usize = 64 * 1024;

/// 编码探测结果
#[derive(Debug, Clone, PartialEq)]
pub struct EncodingGuess {
    pub encoding: &'static Encoding,
    /// BOM / UTF-8 严格校验通过的判定是确定的；chardetng 猜测为 false
    pub confident: bool,
    /// 二进制启发式命中（NUL 密度）→ 前端走 hex 视图
    pub is_binary: bool,
}

/// BOM 探测（三种：UTF-8 / UTF-16LE / UTF-16BE）
pub fn detect_bom(bytes: &[u8]) -> Option<&'static Encoding> {
    if bytes.starts_with(&[0xEF, 0xBB, 0xBF]) {
        Some(encoding_rs::UTF_8)
    } else if bytes.starts_with(&[0xFF, 0xFE]) {
        Some(encoding_rs::UTF_16LE)
    } else if bytes.starts_with(&[0xFE, 0xFF]) {
        Some(encoding_rs::UTF_16BE)
    } else {
        None
    }
}

/// NUL 字节密度启发式：>30% 判二进制（UTF-16 文本无 BOM 时 NUL 密度 ~50%，也归 hex 兜底）
pub fn is_binary_by_nul(bytes: &[u8]) -> bool {
    if bytes.is_empty() {
        return false;
    }
    let nul = bytes.iter().filter(|&&b| b == 0).count();
    nul * 100 > bytes.len() * 30
}

/// UTF-8 严格校验前，把尾部可能被截断的多字节字符切掉（sniff 边界不在字符中间才可判）
pub(crate) fn utf8_safe_prefix(bytes: &[u8]) -> &[u8] {
    if bytes.is_empty() {
        return bytes;
    }
    let mut end = bytes.len();
    for back in 1..=(4.min(bytes.len())) {
        let b = bytes[end - back];
        if b < 0x80 {
            break; // ASCII 边界，完整
        }
        if b & 0xC0 == 0xC0 {
            let need = if b >= 0xF0 {
                4
            } else if b >= 0xE0 {
                3
            } else if b >= 0xC0 {
                2
            } else {
                1 // 非法 lead byte（0x80~0xBF 单独出现），交给 from_utf8 判
            };
            if back < need {
                end -= back; // 尾部字符被截断，砍掉
            }
            break;
        }
    }
    &bytes[..end]
}

/// 一次性编码探测：BOM → 二进制启发式 → UTF-8 严格校验 → chardetng
pub fn detect_encoding(sniff: &[u8]) -> EncodingGuess {
    if let Some(enc) = detect_bom(sniff) {
        return EncodingGuess {
            encoding: enc,
            confident: true,
            is_binary: false,
        };
    }
    if is_binary_by_nul(sniff) {
        return EncodingGuess {
            encoding: encoding_rs::WINDOWS_1252,
            confident: false,
            is_binary: true,
        };
    }
    let safe = utf8_safe_prefix(sniff);
    if std::str::from_utf8(safe).is_ok() {
        return EncodingGuess {
            encoding: encoding_rs::UTF_8,
            confident: true,
            is_binary: false,
        };
    }
    let mut detector = EncodingDetector::new();
    detector.feed(sniff, true);
    EncodingGuess {
        encoding: detector.guess(None, true),
        confident: false,
        is_binary: false,
    }
}

/// 增量解码器：状态跨块携带（UTF-16 半 code unit / GBK 双字节尾部都由 Decoder 管理）
pub struct IncrementalDecoder {
    decoder: Decoder,
    /// 是否出现过非法字节（替换 U+FFFD）→ 会话标记「编码 imperfect」
    pub has_error: bool,
    /// 是否已剥过首个 BOM 字符（U+FEFF）
    bom_stripped: bool,
}

impl IncrementalDecoder {
    pub fn new(encoding: &'static Encoding) -> Self {
        Self {
            decoder: encoding.new_decoder(),
            has_error: false,
            bom_stripped: false,
        }
    }

    /// 解码一块；`last = true` 表示输入结束（残余不完整字符按编码规范收尾）
    pub fn decode_chunk(&mut self, bytes: &[u8], last: bool) -> String {
        let need = self
            .decoder
            .max_utf8_buffer_length(bytes.len())
            .unwrap_or(bytes.len() * 4 + 4);
        let mut out = String::with_capacity(need);
        let (_result, _read, had_errors) = self.decoder.decode_to_string(bytes, &mut out, last);
        if had_errors {
            self.has_error = true;
        }
        if !self.bom_stripped {
            self.bom_stripped = true;
            if let Some(stripped) = out.strip_prefix('\u{FEFF}') {
                out = stripped.to_string();
            }
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bom_detection_three_kinds() {
        assert_eq!(
            detect_bom(&[0xEF, 0xBB, 0xBF, 0x61]),
            Some(encoding_rs::UTF_8)
        );
        assert_eq!(
            detect_bom(&[0xFF, 0xFE, 0x61, 0x00]),
            Some(encoding_rs::UTF_16LE)
        );
        assert_eq!(
            detect_bom(&[0xFE, 0xFF, 0x00, 0x61]),
            Some(encoding_rs::UTF_16BE)
        );
        assert_eq!(detect_bom(&[0x61, 0x62]), None);
        assert_eq!(detect_bom(&[]), None);
    }

    #[test]
    fn nul_density_binary_heuristic() {
        assert!(is_binary_by_nul(&vec![0u8; 100]));
        // 31% NUL → binary
        let mut data = vec![0x41u8; 100];
        for b in data.iter_mut().take(31) {
            *b = 0;
        }
        assert!(is_binary_by_nul(&data));
        // 10% NUL → 非二进制
        let mut data = vec![0x41u8; 100];
        for b in data.iter_mut().take(10) {
            *b = 0;
        }
        assert!(!is_binary_by_nul(&data));
        assert!(!is_binary_by_nul(b"plain text"));
        assert!(!is_binary_by_nul(&[]));
    }

    #[test]
    fn detect_utf8_ascii_and_cjk() {
        let g = detect_encoding("hello world\nsecond line".as_bytes());
        assert_eq!(g.encoding, encoding_rs::UTF_8);
        assert!(g.confident);
        assert!(!g.is_binary);

        let g = detect_encoding("中文内容，混合 English。\n第二行".as_bytes());
        assert_eq!(g.encoding, encoding_rs::UTF_8);
        assert!(g.confident);
    }

    #[test]
    fn detect_sniff_cut_inside_multibyte_is_still_utf8() {
        // "中" = E4 B8 AD：sniff 切在字符中间也不能误判非 UTF-8
        let full = "中文字符串".as_bytes();
        for cut in 1..full.len() {
            let g = detect_encoding(&full[..cut]);
            assert_eq!(g.encoding, encoding_rs::UTF_8, "cut={cut}");
            assert!(g.confident, "cut={cut}");
        }
    }

    #[test]
    fn detect_gbk_fallback_when_not_utf8() {
        // GBK 的 "中文" = D6 D0 CE C4，不是合法 UTF-8
        let g = detect_encoding(&[0xD6, 0xD0, 0xCE, 0xC4, 0x0A]);
        assert!(!g.is_binary);
        assert!(!g.confident); // chardetng 猜测
        assert_eq!(g.encoding, encoding_rs::GBK, "chardetng 应猜出 GBK");
    }

    #[test]
    fn detect_utf16_without_bom_falls_to_binary() {
        // 无 BOM UTF-16LE "ab"：61 00 62 00，NUL 密度 50% → 二进制分支
        let g = detect_encoding(&[0x61, 0x00, 0x62, 0x00, 0x0A, 0x00]);
        assert!(g.is_binary);
    }

    #[test]
    fn detect_utf16_with_bom_is_text() {
        let mut data = vec![0xFF, 0xFE];
        data.extend_from_slice(
            "hello\n"
                .encode_utf16()
                .flat_map(u16::to_le_bytes)
                .collect::<Vec<u8>>()
                .as_slice(),
        );
        let g = detect_encoding(&data);
        assert_eq!(g.encoding, encoding_rs::UTF_16LE);
        assert!(g.confident);
        assert!(!g.is_binary);
    }

    #[test]
    fn incremental_decode_utf8_chunked_multibyte() {
        // "中文" UTF-8 = E4 B8 AD E6 96 87，按 1 字节一块拆开，跨块状态必须拼回完整字符
        let src = "中文abc".as_bytes();
        let mut dec = IncrementalDecoder::new(encoding_rs::UTF_8);
        let mut acc = String::new();
        for (i, b) in src.iter().enumerate() {
            acc.push_str(&dec.decode_chunk(&[*b], i == src.len() - 1));
        }
        assert_eq!(acc, "中文abc");
        assert!(!dec.has_error);
    }

    #[test]
    fn incremental_decode_gbk_chunked() {
        // GBK "中文" = D6 D0 CE C4，双字节按 1 字节拆
        let src: &[u8] = &[0xD6, 0xD0, 0xCE, 0xC4, 0x0A];
        let mut dec = IncrementalDecoder::new(encoding_rs::GBK);
        let mut acc = String::new();
        for (i, b) in src.iter().enumerate() {
            acc.push_str(&dec.decode_chunk(&[*b], i == src.len() - 1));
        }
        assert_eq!(acc, "中文\n");
    }

    #[test]
    fn incremental_decode_utf16le_chunked() {
        let mut src = "a中\n"
            .encode_utf16()
            .flat_map(u16::to_le_bytes)
            .collect::<Vec<_>>();
        // 拆成 2 字节一块（半 code unit 边界也要能跨）
        let mut dec = IncrementalDecoder::new(encoding_rs::UTF_16LE);
        let mut acc = String::new();
        let last = src.len();
        let mut i = 0;
        while i < last {
            let end = (i + 2).min(last);
            acc.push_str(&dec.decode_chunk(&src[i..end], end == last));
            i = end;
        }
        assert_eq!(acc, "a中\n");
        src.clear();
    }

    #[test]
    fn incremental_decode_marks_invalid_bytes() {
        let mut dec = IncrementalDecoder::new(encoding_rs::UTF_8);
        let out = dec.decode_chunk(&[0xFF, 0xFE, 0x00], true); // 0xFF 非法 UTF-8
        assert!(out.contains('\u{FFFD}'));
        assert!(dec.has_error);
    }

    #[test]
    fn incremental_decode_strips_bom_char() {
        let mut dec = IncrementalDecoder::new(encoding_rs::UTF_8);
        let out = dec.decode_chunk(&[0xEF, 0xBB, 0xBF, 0x61], true);
        assert_eq!(out, "a");
    }
}
