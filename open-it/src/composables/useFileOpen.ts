/**
 * 打开文件编排（产品需求 §2 旅程 B/C）：dialog/拖拽路径 → 会话 → 标签 + 历史
 *
 * viewerKind 静态路由在前，isBinary 运行时修正在后（registry 两级判定）；
 * `encoding` 传入时跳过探测按指定编码解码（编码切换重开，v1.5）。
 */

import { closeSession, openSession } from '@/services/bridge'
import { track } from '@/utils/telemetry'
import { useTabsStore } from '@/stores/tabs'
import { useHistoryStore } from '@/stores/history'
import { resolveViewer, viewerKindForFile } from '@/viewers/registry'

/** 路径 → 文件名（会话恢复建错误标签复用） */
export function fileNameOf(path: string): string {
  const idx = Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/'))
  return idx >= 0 ? path.slice(idx + 1) : path
}

export async function openFilePath(path: string, encoding?: string): Promise<void> {
  const tabs = useTabsStore()
  const history = useHistoryStore()
  const name = fileNameOf(path)
  const kind = viewerKindForFile(name)
  const tab = tabs.createTab(path, name, kind)
  if (tab.sessionId !== null) return // 已开 → 幂等激活

  try {
    const started = performance.now()
    const opened = await openSession(path, encoding)
    track({ type: 'open', path, ms: Math.round(performance.now() - started), kind })
    tabs.fillSession(path, opened.sessionId, resolveViewer(kind, opened.isBinary), opened.size)
    tabs.setEncoding(path, opened.encoding)
    void history.touch(path, name, opened.size)
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : String(e)
    tabs.failTab(path, message)
  }
}

export async function openViaDialog(): Promise<void> {
  const { open } = await import('@tauri-apps/plugin-dialog')
  const picked = await open({ multiple: true })
  if (!picked) return
  const paths = Array.isArray(picked) ? picked : [picked]
  await Promise.all(paths.map((p) => openFilePath(p)))
}

/** 编码切换重开（v1.5）：作废旧会话 → 按指定编码重建 */
export async function reopenWithEncoding(path: string, encoding: string): Promise<void> {
  const tabs = useTabsStore()
  const tab = tabs.tabs.find((t) => t.path === path)
  if (tab?.sessionId !== null && tab?.sessionId !== undefined) {
    await closeSession(tab.sessionId) // 幂等：LRU 淘汰后再关也安全
  }
  tabs.resetSession(path)
  await openFilePath(path, encoding)
}
