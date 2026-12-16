/**
 * 会话恢复（启动回显上次关闭时打开的文件）
 *
 * 保存：标签集/激活态变化 debounce 落 KV（settings.db 同库独立 key），关闭请求时 flush——
 *       任何时刻硬退最多丢最后一次变更后 400ms；
 * 恢复：启动无 argv 且「启动恢复会话」开启时依序重开（保序），激活态一并还原；
 * 丢文件：path_exists 前置探测，缺失标签直接建为错误态（友好文案「文件不存在或已被移动」），
 *         不吞系统错误、不中断其余标签恢复。
 *
 * 纯函数（serialize/parse/plan）与编排同文件，便于单测；bridge 仅在编排时触达。
 */

import { getSetting, pathExists, setSetting } from '@/services/bridge'
import { useTabsStore, type Tab } from '@/stores/tabs'
import { viewerKindForFile } from '@/viewers/registry'
import { fileNameOf, openFilePath } from './useFileOpen'

export const SESSION_KEY = 'openit.session.v1'

export interface SavedSession {
  paths: string[]
  activePath: string | null
  savedAt: number
}

export function serializeSession(paths: string[], activePath: string | null, savedAt = Date.now()): string {
  return JSON.stringify({ paths, activePath, savedAt } satisfies SavedSession)
}

/** 非法 JSON / 形状不符 → null（整体作废，不做字段级兜底链） */
export function parseSession(raw: string | null): SavedSession | null {
  if (raw === null) return null
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (typeof parsed !== 'object' || parsed === null) return null
  const s = parsed as Partial<SavedSession>
  if (!Array.isArray(s.paths) || s.paths.some((p) => typeof p !== 'string')) return null
  if (s.activePath !== null && typeof s.activePath !== 'string') return null
  return { paths: s.paths, activePath: s.activePath, savedAt: typeof s.savedAt === 'number' ? s.savedAt : 0 }
}

/** 存在性探测结果 → 恢复计划（保序；缺失单列） */
export function restorePlan(
  paths: string[],
  existsByPath: Record<string, boolean>,
): { open: string[]; missing: string[] } {
  const open: string[] = []
  const missing: string[] = []
  for (const p of paths) {
    if (existsByPath[p]) open.push(p)
    else missing.push(p)
  }
  return { open, missing }
}

export async function saveSession(tabs: Tab[], activeId: string | null): Promise<void> {
  const activePath = tabs.find((t) => t.id === activeId)?.path ?? null
  await setSetting(
    SESSION_KEY,
    serializeSession(
      tabs.map((t) => t.path),
      activePath,
    ),
  )
}

export async function loadSession(): Promise<SavedSession | null> {
  return parseSession(await getSetting(SESSION_KEY))
}

/**
 * 启动恢复编排：按保存顺序单循环处理（顺序严格还原）——存在 → 重开，缺失 →
 * 就地建丢失标签（不 mmap 开会话）；最后还原激活态。
 * `enabled=false`（「启动恢复会话」关闭）直接跳过；保存不受开关影响。
 */
export async function restoreLastSession(opts: { enabled: boolean }): Promise<void> {
  if (!opts.enabled) return
  const saved = await loadSession()
  if (!saved || saved.paths.length === 0) return

  const flags = await Promise.all(saved.paths.map(async (p) => [p, await pathExists(p)] as const))
  const existsByPath = Object.fromEntries(flags)

  const tabs = useTabsStore()
  for (const p of saved.paths) {
    if (existsByPath[p]) {
      await openFilePath(p)
      continue
    }
    // 失踪文件不 mmap 开会话：就地建标签进丢失态，内容区给出友好说明
    const name = fileNameOf(p)
    tabs.createTab(p, name, viewerKindForFile(name))
    tabs.markMissing(p, MISSING_MESSAGE)
  }

  const active = saved.activePath ? tabs.tabs.find((t) => t.path === saved.activePath) : undefined
  if (active) tabs.activate(active.id)
}

/** 丢失标签的统一文案（探针断言也依赖此句） */
export const MISSING_MESSAGE = '文件不存在或已被移动（可能已被删除、改名或换了盘）'
