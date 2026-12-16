/**
 * 标签页状态机（产品需求 §3.5：多标签 + Ctrl+Shift+T 重开刚关）
 *
 * tab.sessionId 由 bridge 层填入；store 只管标签生命周期，不碰 Rust。
 */

import { defineStore } from 'pinia'
import type { ViewerKind } from '@/viewers/registry'

export interface Tab {
  id: string
  path: string
  name: string
  /** Rust 会话 id；打开成功后填入 */
  sessionId: number | null
  /** 文件字节数；打开成功后回填（hex 视图总行数依赖，缺失会渲染空白） */
  size: number | null
  kind: ViewerKind
  /** 会话实际使用的编码（encoding_rs 名称，如 "UTF-8" / "GB18030"） */
  encoding: string | null
  /** 打开失败信息（契约失败直接展示，不静默吞） */
  error: string | null
  /** 文件已丢失（会话恢复时探测不存在）：ViewerHost 优先渲染丢失态，不进任何 viewer */
  missing: boolean
}

/** 重开栈元素：只记路径与名字，重开时重新走完整打开流程 */
export interface ClosedTab {
  path: string
  name: string
}

let tabSeq = 0
function nextTabId(): string {
  tabSeq += 1
  return `tab-${tabSeq}`
}

export const useTabsStore = defineStore('tabs', {
  state: () => ({
    tabs: [] as Tab[],
    activeId: null as string | null,
    closedStack: [] as ClosedTab[],
  }),

  getters: {
    activeTab(state): Tab | null {
      return state.tabs.find((t) => t.id === state.activeId) ?? null
    },
    canReopen(state): boolean {
      return state.closedStack.length > 0
    },
  },

  actions: {
    /** 登记新标签（sessionId 先空，bridge 成功后 fillSession）；同路径已开则直接激活 */
    createTab(path: string, name: string, kind: ViewerKind): Tab {
      const existing = this.tabs.find((t) => t.path === path)
      if (existing) {
        this.activate(existing.id)
        return existing
      }
      const tab: Tab = {
        id: nextTabId(),
        path,
        name,
        sessionId: null,
        size: null,
        kind,
        encoding: null,
        error: null,
        missing: false,
      }
      this.tabs.push(tab)
      this.activeId = tab.id
      return tab
    },

    fillSession(path: string, sessionId: number, kind: ViewerKind, size: number): void {
      const tab = this.tabs.find((t) => t.path === path)
      if (!tab) return
      tab.sessionId = sessionId
      tab.size = size
      tab.kind = kind
    },

    setEncoding(path: string, encoding: string): void {
      const tab = this.tabs.find((t) => t.path === path)
      if (tab) tab.encoding = encoding
    },

    /** 会话复位（编码切换重开前置：旧会话作废，等待重新建立） */
    resetSession(path: string): void {
      const tab = this.tabs.find((t) => t.path === path)
      if (tab) {
        tab.sessionId = null
        tab.encoding = null
        tab.error = null
      }
    },

    failTab(path: string, message: string): void {
      const tab = this.tabs.find((t) => t.path === path)
      if (tab) tab.error = message
    },

    /** 文件丢失标记（会话恢复探测不存在）：错误文案 + ViewerHost 走丢失态 */
    markMissing(path: string, message: string): void {
      const tab = this.tabs.find((t) => t.path === path)
      if (tab) {
        tab.missing = true
        tab.error = message
      }
    },

    closeTab(id: string): void {
      const idx = this.tabs.findIndex((t) => t.id === id)
      if (idx === -1) return
      const [tab] = this.tabs.splice(idx, 1)
      this.closedStack.push({ path: tab.path, name: tab.name })
      if (this.activeId === id) {
        const next = this.tabs[Math.min(idx, this.tabs.length - 1)]
        this.activeId = next ? next.id : null
      }
    },

    /** Ctrl+Shift+T：弹出最近关闭的标签路径（由调用方重新走 openFile 流程） */
    popClosed(): ClosedTab | null {
      return this.closedStack.pop() ?? null
    },

    activate(id: string): void {
      if (this.tabs.some((t) => t.id === id)) {
        this.activeId = id
      }
    },

    /** 回首页（品牌点击）：activeId 置 null 触发 HomeView；标签全保留可再点回 */
    goHome(): void {
      this.activeId = null
    },

    /** Ctrl+Tab(+Shift)：相邻标签循环切换 */
    activateAdjacent(delta: 1 | -1): void {
      if (this.tabs.length === 0) return
      const i = this.tabs.findIndex((t) => t.id === this.activeId)
      const base = i === -1 ? 0 : i
      const next = (base + delta + this.tabs.length) % this.tabs.length
      const target = this.tabs[next]
      if (target) this.activeId = target.id
    },

    /** Ctrl+1~9：跳第 N 个标签（9 = 最后一个，快捷键清单 §1） */
    activateByIndex(index: number): void {
      if (this.tabs.length === 0) return
      const i = index === 8 ? this.tabs.length - 1 : index
      const target = this.tabs[i]
      if (target) this.activeId = target.id
    },

    /** 标签拖拽重排 */
    reorder(from: number, to: number): void {
      if (from < 0 || from >= this.tabs.length || to < 0 || to >= this.tabs.length || from === to) {
        return
      }
      const [tab] = this.tabs.splice(from, 1)
      this.tabs.splice(to, 0, tab)
    },
  },
})
