/**
 * Open It 行协议 TS 镜像（对应 openit-core `protocol.rs`，serde camelCase）
 *
 * 骨架期手写对齐；src-tauri 集成 tauri-specta 后（debug 启动自动导出
 * `bindings.ts`），此文件保留为手写协议文档，前端逐步切到生成物。
 */

/** 单行数据（行号 0-based） */
export interface LineData {
  n: number
  text: string
  /** 超过单行 10K 字符上限被截断（UI 提示「点开按 hex 看」） */
  truncated: boolean
}

/** 会话打开返回（open 立即带回首屏） */
export interface SessionOpened {
  sessionId: number
  path: string
  fileName: string
  size: number
  /** encoding_rs 编码名（"UTF-8" / "GBK" / "UTF-16LE" ...） */
  encoding: string
  encodingConfident: boolean
  /** true → 前端走 hex 视图分支 */
  isBinary: boolean
  firstLines: LineData[]
  /** null = 行索引后台统计中（UI 显示「≥ N 行（统计中…）」） */
  lineCount: number | null
}

/** 行索引后台扫描进度 */
export interface IndexProgress {
  sessionId: number
  indexedLines: number
  done: boolean
}

/** 全文搜索命中 */
export interface SearchHit {
  /** 行号；行索引未覆盖到该偏移时为 null（byteOffset 恒可用） */
  line: number | null
  byteOffset: number
  preview: string
}

/** 一轮流式搜索返回（前端反复调用直到 done） */
export interface SearchResult {
  hits: SearchHit[]
  scannedTo: number
  done: boolean
}

/** 单行显示上限（与 Rust MAX_LINE_CHARS 对齐） */
export const MAX_LINE_CHARS = 10_000

/** MRU 历史条目（Rust HistoryEntry 镜像，rusqlite 落库） */
export interface HistoryEntryRow {
  path: string
  name: string
  size: number
  /** Unix 毫秒时间戳 */
  lastOpenedAt: number
  openCount: number
  pinned: boolean
  missing: boolean
}
