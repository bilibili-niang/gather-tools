/**
 * Share Pinia Store - 分享全局状态
 *
 * Story: 2.1-2.5 + 3.1-3.4
 * 资源管理收敛为纯爬取管线（2026-08-27）：发布线 action 已移除，仅保留浏览。
 * （2026-09-29 分类体系退役：categories 状态与 fetchCategories 已移除，分类维度走标签。）
 */

import { defineStore } from 'pinia'
import {
  listShares, getShareDetail,
  type ShareItem, type ListParams
} from '@/api/share'

interface ShareState {
  list: ShareItem[]
  total: number
  current: number
  size: number
  detail: ShareItem | null
  loading: boolean
}

export const useShareStore = defineStore('share', {
  state: (): ShareState => ({
    list: [],
    total: 0,
    current: 1,
    size: 20,
    detail: null,
    loading: false
  }),

  actions: {
    async fetchList(params: ListParams = {}) {
      this.loading = true
      try {
        const res = await listShares({ current: this.current, size: this.size, ...params })
        if (res?.isSuccess()) {
          const data = res.getData()
          this.list = data?.records || []
          this.total = data?.total || 0
          this.current = data?.current || 1
          this.size = data?.size || 20
        }
      } finally {
        this.loading = false
      }
    },

    /** 追加下一页数据（用于 C 端首页分页） */
    async appendList(params: ListParams = {}, targetPage?: number) {
      if (this.loading) return
      this.loading = true
      try {
        const nextPage = targetPage ?? this.current + 1
        const res = await listShares({ current: nextPage, size: this.size, ...params })
        if (res?.isSuccess()) {
          const data = res.getData()
          this.list.push(...(data?.records || []))
          this.current = data?.current || nextPage
          this.total = data?.total || this.total
          this.size = data?.size || this.size
        }
      } finally {
        this.loading = false
      }
    },

    async fetchDetail(id: string) {
      const res = await getShareDetail(id)
      if (res?.isSuccess()) {
        const data = res.getData()
        this.detail = data
        return data
      }
      return null
    }
  }
})
