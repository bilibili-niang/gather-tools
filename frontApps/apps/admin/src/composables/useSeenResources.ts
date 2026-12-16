/**
 * C 端已读资源标记（FR-3b，2026-09-09 资源首页质量与列表体验需求）
 *
 * 进入过详情页的资源记入 localStorage（纯本地不上报，无服务端痕迹），
 * 列表渲染时 `has(id)` 判断是否加 `resource-card--seen` 降权样式。
 * 上限 FIFO 裁剪防 localStorage 无限膨胀；SSG 安全：全部操作仅客户端执行。
 */
import { ref } from 'vue'

const SEEN_KEY = 'share:seen-resources'
const SEEN_MAX = 500

function loadSeen(): string[] {
  try {
    const raw = localStorage.getItem(SEEN_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return Array.isArray(parsed) ? parsed.filter(v => typeof v === 'string') : []
  } catch {
    return []
  }
}

function persistSeen(list: string[]) {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify(list))
  } catch {
    // 存储满/隐私模式等：已读标记是增强功能，静默降级
  }
}

const seenIds = ref<Set<string>>(new Set(loadSeen()))

export function useSeenResources() {
  /** 进入详情页时调用：Set 语义去重 + FIFO 上限裁剪 */
  const markSeen = (id: string) => {
    if (!id || seenIds.value.has(id)) return
    const list = loadSeen()
    list.push(id)
    while (list.length > SEEN_MAX) list.shift()
    persistSeen(list)
    seenIds.value = new Set(list)
  }

  /** 列表渲染判断（响应式：markSeen 后已渲染卡片无需刷新也会更新） */
  const has = (id: string) => seenIds.value.has(id)

  return { markSeen, has }
}
