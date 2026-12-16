//! Open It 核心引擎（壳无关，ADR-001 保险条款：未来可 FFI 进其它壳）
//!
//! 模块划分见《OpenIt虚拟文本视图设计》：
//! - [`encoding`]：编码探测（BOM → UTF-8 校验 → chardetng）+ 增量解码
//! - [`lines`]：稀疏行索引（每 512 行一个字节偏移检查点）
//! - [`session`]：mmap 文件会话 + LRU 会话缓存（最近 5 个保活）
//! - [`search`]：memmem 流式全文搜索（GB 级秒级，结果带行号）
//! - [`protocol`]：行协议类型（serde + specta，与前端 TS 镜像对齐）

pub mod encoding;
pub mod history;
pub mod lines;
pub mod protocol;
pub mod search;
pub mod session;
pub mod settings;

/// core 层统一错误
#[derive(Debug, thiserror::Error)]
pub enum CoreError {
    #[error("IO 错误: {0}")]
    Io(#[from] std::io::Error),
    #[error("会话不存在: {0}")]
    SessionNotFound(u64),
    #[error("路径不是文件: {0}")]
    NotAFile(String),
    #[error("未知编码: {0}")]
    UnknownEncoding(String),
}

pub type CoreResult<T> = Result<T, CoreError>;
