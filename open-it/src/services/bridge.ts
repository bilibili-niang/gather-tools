/**
 * Tauri invoke 薄层：commands 类型化封装（Rust 侧 src-tauri/src/commands.rs 对应）
 *
 * 契约：非 Tauri 环境调用会直接抛错（无浏览器降级实现）。
 */

import { invoke } from '@tauri-apps/api/core'
import type { HistoryEntryRow, IndexProgress, LineData, SearchResult, SessionOpened } from '@open-it/types'

// ---- 文件会话 ----

/** 打开会话（encoding 传 WHATWG label 时跳过探测直接按指定编码解码） */
export function openSession(path: string, encoding?: string): Promise<SessionOpened> {
  return invoke<SessionOpened>('open_session', encoding ? { path, encoding } : { path })
}

export function readLines(sessionId: number, startLine: number, count: number): Promise<LineData[]> {
  return invoke<LineData[]>('read_lines', { sessionId, startLine, count })
}

export function advanceIndex(sessionId: number): Promise<IndexProgress> {
  return invoke<IndexProgress>('advance_index', { sessionId })
}

/** hex 视图数据源：读取会话原始字节区间 */
export function readBytes(sessionId: number, offset: number, len: number): Promise<number[]> {
  return invoke<number[]>('read_bytes', { sessionId, offset, len })
}

/** 流式搜索一轮（pos 为上次 scannedTo） */
export function searchSession(
  sessionId: number,
  query: string,
  pos: number,
  budget: number,
  maxHits: number,
): Promise<SearchResult> {
  return invoke<SearchResult>('search_session', { sessionId, query, pos, budget, maxHits })
}

/** 关闭会话（幂等：LRU 淘汰后再关也安全） */
export function closeSession(sessionId: number): Promise<void> {
  return invoke<void>('close_session', { sessionId })
}

// ---- MRU 历史（rusqlite 落库） ----

export function historyList(): Promise<HistoryEntryRow[]> {
  return invoke<HistoryEntryRow[]>('history_list')
}

export function historyTouch(path: string, name: string, size: number): Promise<void> {
  return invoke<void>('history_touch', { path, name, size })
}

export function historyRemove(path: string): Promise<void> {
  return invoke<void>('history_remove', { path })
}

export function historyClear(): Promise<void> {
  return invoke<void>('history_clear')
}

export function historyTogglePin(path: string): Promise<boolean> {
  return invoke<boolean>('history_toggle_pin', { path })
}

export function historyMarkMissing(paths: string[], missing: boolean): Promise<void> {
  return invoke<void>('history_mark_missing', { paths, missing })
}

// ---- 设置（SQLite KV，Rust 首帧注入依赖，ADR-010） ----

export function getSetting(key: string): Promise<string | null> {
  return invoke<string | null>('settings_get', { key })
}

export function setSetting(key: string, value: string): Promise<void> {
  return invoke<void>('settings_set', { key, value })
}

/** 容器格式整文件字节（word/xmind 前端解析用；上限 50MB） */
export function readFileBytes(sessionId: number): Promise<number[]> {
  return invoke<number[]>('read_file_bytes', { sessionId })
}

/** 一次性取走首启动 argv 文件列表（竞态修复：拉取模型替代 emit，2026-10-26） */
export function takeStartupFiles(): Promise<string[]> {
  return invoke<string[]>('startup_files_take')
}

/** 路径存在性探测（会话恢复前置：丢文件标签直接进错误态而非吞系统错误） */
export function pathExists(path: string): Promise<boolean> {
  return invoke<boolean>('path_exists', { path })
}
