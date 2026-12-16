//! 行协议类型（serde + specta，前端 TS 镜像在 `packages/types/src/index.ts`）
//!
//! 协议约定见《OpenIt虚拟文本视图设计》§3：
//! - `lines(sessionId, startLine, count)` → `[{ n, text, truncated }]`
//! - v1 用 JSON，协议层留二进制 packed buffer 升级空间
//! - 行号一律 0-based（展示层负责 +1）

use serde::{Deserialize, Serialize};
use specta::Type;

/// 单行显示上限（设计文档 §3 超长行硬顶：日志单行 10MB 真实存在，绝不进 DOM）
pub const MAX_LINE_CHARS: usize = 10_000;

/// 单行数据
#[derive(Debug, Clone, Serialize, Deserialize, Type, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LineData {
    /// 行号（0-based）
    pub n: u64,
    pub text: String,
    /// 超过 `MAX_LINE_CHARS` 被截断（UI 提示「点开按 hex 看」）
    pub truncated: bool,
}

/// 会话打开返回（open 立即带回首屏，用户瞬间看到第一页）
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SessionOpened {
    pub session_id: u64,
    pub path: String,
    pub file_name: String,
    pub size: u64,
    /// encoding_rs 编码名（如 "UTF-8" / "GBK" / "UTF-16LE"）
    pub encoding: String,
    pub encoding_confident: bool,
    /// 二进制 → 前端走 hex 视图分支（永不弹「无法打开」，铁律 3）
    pub is_binary: bool,
    pub first_lines: Vec<LineData>,
    /// None = 行索引仍在后台统计中（UI 显示「≥ N 行（统计中…）」）
    pub line_count: Option<u64>,
}

/// 行索引后台扫描进度
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct IndexProgress {
    pub session_id: u64,
    pub indexed_lines: u64,
    pub done: bool,
}

/// 全文搜索命中
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    /// 行号；行索引尚未覆盖到该偏移时为 None（byte_offset 恒可用，索引完成后可重算）
    pub line: Option<u64>,
    pub byte_offset: u64,
    /// 命中行预览（截断，避免超长行进协议）
    pub preview: String,
}

/// 一轮流式搜索的返回（前端反复调用直到 done）
#[derive(Debug, Clone, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct SearchResult {
    /// 本轮新增命中
    pub hits: Vec<SearchHit>,
    /// 已扫到的字节偏移（下一轮从这里继续）
    pub scanned_to: u64,
    /// 是否已扫完全文件
    pub done: bool,
}
