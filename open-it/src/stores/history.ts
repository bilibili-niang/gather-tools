/**
 * MRU 首页历史库（产品需求 §3.1）
 *
 * 数据源：Rust rusqlite（`history.db`，v1.5 起替换骨架期 localStorage），
 * store 接口保持不变（touch/remove/clear/togglePin/markMissing 语义一致）。
 */

import { defineStore } from 'pinia'
import type { TypeFamily } from '@/viewers/registry'
import { typeFamilyForFile } from '@/viewers/registry'
import type { HistoryEntry, HistoryEntryRow } from '@open-it/types'
import {
  historyClear,
  historyList,
  historyMarkMissing,
  historyRemove,
  historyTogglePin,
  historyTouch,
} from '@/services/bridge'

function fromRow(row: HistoryEntryRow): HistoryEntry {
  return {
    path: row.path,
    name: row.name,
    size: row.size,
    lastOpenedAt: row.lastOpenedAt,
    openCount: row.openCount,
    pinned: row.pinned,
    missing: row.missing,
  }
}

export const useHistoryStore = defineStore('history', {
  state: () => ({
    entries: [] as HistoryEntry[],
    loaded: false,
  }),

  getters: {
    /** 置顶优先（落库侧已排序，此处兜序保证 getter 纯函数语义） */
    sorted(state): HistoryEntry[] {
      return [...state.entries].sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1
        return b.lastOpenedAt - a.lastOpenedAt
      })
    },
  },

  actions: {
    /** 启动拉取（tauri 环境失败即抛——契约失败不静默吞） */
    async load(): Promise<void> {
      if (this.loaded) return
      const rows = await historyList()
      this.entries = rows.map(fromRow)
      this.loaded = true
    },

    async touch(path: string, name: string, size: number): Promise<void> {
      await historyTouch(path, name, size)
      const existing = this.entries.find((e) => e.path === path)
      if (existing) {
        existing.lastOpenedAt = Date.now()
        existing.openCount += 1
        existing.size = size
        existing.missing = false
      } else {
        this.entries.push({
          path,
          name,
          size,
          lastOpenedAt: Date.now(),
          openCount: 1,
          pinned: false,
          missing: false,
        })
      }
    },

    async remove(path: string): Promise<void> {
      await historyRemove(path)
      this.entries = this.entries.filter((e) => e.path !== path)
    },

    async clear(): Promise<void> {
      await historyClear()
      this.entries = []
    },

    async togglePin(path: string): Promise<void> {
      const pinned = await historyTogglePin(path)
      const entry = this.entries.find((e) => e.path === path)
      if (entry) entry.pinned = pinned
    },

    async markMissing(paths: string[], missing: boolean): Promise<void> {
      await historyMarkMissing(paths, missing)
      const set = new Set(paths)
      for (const entry of this.entries) {
        if (set.has(entry.path)) entry.missing = missing
      }
    },

    /** 类型族 + 关键字（路径/文件名包含，大小写不敏感）过滤 */
    filter(family: TypeFamily | 'all', keyword: string): HistoryEntry[] {
      const kw = keyword.trim().toLowerCase()
      return this.sorted.filter((e) => {
        if (family !== 'all' && typeFamilyForFile(e.name) !== family) return false
        if (kw && !e.path.toLowerCase().includes(kw)) return false
        return true
      })
    },
  },
})
