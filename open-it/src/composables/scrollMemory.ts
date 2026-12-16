/**
 * 滚动位置记忆（打开文件时回显上次浏览到的位置）
 *
 * 存储：settings.db KV（`openit.scroll.v1`）→ `Record<path, { y, at }>`；
 *       `y` 的语义由各查看器自定（text/hex 存虚拟行号，markdown/csv 存像素 scrollTop），
 *       保存与恢复都由同一查看器解释，跨查看器不互通（同一文件 viewerKind 固定，无歧义）。
 * 写入：滚动 debounce 400ms 合并落 KV；viewer 卸载（关标签/切标签）flush 兜底，
 *       避免最后 400ms 窗口内的位置丢失。
 * 并发：模块级缓存整张 map（首次读 KV，之后内存合并写），多标签并发写不互相覆盖。
 * 容量：条目上限 500，超限按 `at` 最旧淘汰。
 *
 * 纯函数（parse/cap/serialize）与编排同文件，便于单测。
 */

import { getSetting, setSetting } from '@/services/bridge'

export const SCROLL_KEY = 'openit.scroll.v1'

/** 条目上限：超出按 at 最旧淘汰，防止 KV 无限膨胀 */
export const SCROLL_MAX_ENTRIES = 500

/** 滚动落盘 debounce 窗口 */
export const SCROLL_DEBOUNCE_MS = 400

export interface ScrollEntry {
  /** 位置值（行号或像素，由保存方查看器定义） */
  y: number
  /** 最近一次滚动的毫秒时间戳（LRU 依据） */
  at: number
}

export type ScrollMap = Record<string, ScrollEntry>

/** 非法 JSON / 形状不符 → 空表（整体作废，不做字段级兜底链） */
export function parseScrollMap(raw: string | null): ScrollMap {
  if (raw === null) return {}
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return {}
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {}
  const out: ScrollMap = {}
  for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (!key) continue
    if (typeof value !== 'object' || value === null) continue
    const v = value as Partial<ScrollEntry>
    if (typeof v.y === 'number' && Number.isFinite(v.y) && typeof v.at === 'number') {
      out[key] = { y: v.y, at: v.at }
    }
  }
  return out
}

/** 超限淘汰：按 at 升序保留最新 max 条 */
export function capScrollMap(map: ScrollMap, max: number = SCROLL_MAX_ENTRIES): ScrollMap {
  const keys = Object.keys(map)
  if (keys.length <= max) return map
  const sorted = [...keys].sort((a, b) => map[a].at - map[b].at)
  const out: ScrollMap = {}
  for (const k of sorted.slice(keys.length - max)) out[k] = map[k]
  return out
}

export function serializeScrollMap(map: ScrollMap): string {
  return JSON.stringify(map)
}

// ---- 编排（模块级缓存 + debounce 写） ----

let cache: ScrollMap | null = null
let cacheReady: Promise<void> | null = null

async function ensureCache(): Promise<void> {
  if (cache) return
  if (!cacheReady) {
    cacheReady = getSetting(SCROLL_KEY).then((raw) => {
      cache = parseScrollMap(raw)
    })
  }
  await cacheReady
}

async function persist(): Promise<void> {
  if (!cache) return
  cache = capScrollMap(cache)
  await setSetting(SCROLL_KEY, serializeScrollMap(cache))
}

const timers = new Map<string, number>()

/** 记录某文件滚动位置（debounce 合并落 KV） */
export function recordScroll(path: string, y: number): void {
  if (!Number.isFinite(y) || y < 0) return
  const prev = timers.get(path)
  if (prev !== undefined) window.clearTimeout(prev)
  timers.set(
    path,
    window.setTimeout(() => {
      timers.delete(path)
      void (async () => {
        await ensureCache()
        cache![path] = { y, at: Date.now() }
        await persist()
      })()
    }, SCROLL_DEBOUNCE_MS),
  )
}

/** 立即落盘（viewer 卸载时 flush，避免 debounce 窗口丢最后一次位置） */
export async function flushScroll(path: string, y: number): Promise<void> {
  const t = timers.get(path)
  if (t !== undefined) {
    window.clearTimeout(t)
    timers.delete(path)
  }
  if (!Number.isFinite(y) || y < 0) return
  await ensureCache()
  cache![path] = { y, at: Date.now() }
  await persist()
}

/** 读取某文件上次滚动位置（无记录返回 0） */
export async function loadScroll(path: string): Promise<number> {
  await ensureCache()
  return cache?.[path]?.y ?? 0
}
