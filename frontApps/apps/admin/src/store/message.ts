/**
 * Message Store - 消息盒子全局状态（0925）
 *
 * 全局常驻：MainLayout 挂载 MessageBell 时 init()——拉取未读数 + 常驻订阅
 * WS user-message:{userId}（任务开始/结束回执实时增补角标与列表）。
 * 订阅守卫挂 globalThis（跨 Vite HMR 单例，坑见 realtimeClient.ts 尾注），
 * 已按当前用户订阅则不重复订阅；切换登录用户时退订旧的换新。
 */
import { defineStore } from 'pinia'
import { useUserStore } from '@pkg/core'
import { realtimeClient } from '@/services/realtimeClient'
import {
  getMessageUnreadCount,
  listMessages,
  markAllMessagesRead,
  markMessagesRead,
  clearReadMessages,
  type UserMessageItem
} from '@/api/message'

const PAGE_SIZE = 20
/** 面板列表内存上限：超出后老消息靠翻接口查，防长驻页面内存膨胀 */
const MAX_RECORDS = 200

interface MessageState {
  records: UserMessageItem[]
  total: number
  current: number
  size: number
  unread: number
  loading: boolean
  loaded: boolean
}

export const useMessageStore = defineStore('message', {
  state: (): MessageState => ({
    records: [],
    total: 0,
    current: 0,
    size: PAGE_SIZE,
    unread: 0,
    loading: false,
    loaded: false
  }),

  actions: {
    /** 全局初始化（MessageBell onMounted 调用）：WS 常驻订阅 + 未读数 */
    init() {
      const userId = String(useUserStore().userInfo?.id || '')
      if (!userId) return
      const holder = globalThis as any
      if (holder.__adminMessageWsUserId === userId) return
      // 换用户登录：退订旧订阅再挂新的
      holder.__adminMessageWsUnsubscribe?.()
      holder.__adminMessageWsUnsubscribe = realtimeClient.subscribe(
        `user-message:${userId}`,
        (event: { data: UserMessageItem }) => this.onIncoming(event.data)
      )
      holder.__adminMessageWsUserId = userId
      void this.fetchUnreadCount()
    },

    /**
     * WS 新消息（任务开始/结束回执 + 进度原位更新）：按 id upsert——
     * 进度更新推的是同一行（id 相同，content 变），原位替换不加角标不加总数；
     * 新行（任务开始/结束）才角标 +1、头部插入
     */
    onIncoming(message: UserMessageItem) {
      if (!message?.id) return
      const idx = this.records.findIndex((r) => r.id === message.id)
      if (idx >= 0) {
        // 原位更新（活进度行）：保留面板位置，仅刷新内容/级别
        this.records.splice(idx, 1, message)
        return
      }
      if (message.status === 0) this.unread++
      if (this.loaded) {
        this.records.unshift(message)
        this.total++
        if (this.records.length > MAX_RECORDS) this.records.length = MAX_RECORDS
      }
    },

    async fetchUnreadCount() {
      const res = await getMessageUnreadCount()
      if (res?.isSuccess()) this.unread = res.getData()?.count ?? 0
    },

    /** 首屏/刷新（面板打开时调用） */
    async fetchList() {
      this.loading = true
      try {
        const res = await listMessages({ current: 1, size: this.size })
        if (res?.isSuccess()) {
          const data = res.getData()
          this.records = data?.records || []
          this.total = data?.total || 0
          this.current = 1
          this.loaded = true
        }
      } finally {
        this.loading = false
      }
    },

    /** 追加下一页（加载更多） */
    async loadMore() {
      if (this.loading || this.records.length >= this.total) return
      this.loading = true
      try {
        const res = await listMessages({ current: this.current + 1, size: this.size })
        if (res?.isSuccess()) {
          const data = res.getData()
          this.records.push(...(data?.records || []))
          this.current = data?.current || this.current + 1
          this.total = data?.total || this.total
        }
      } finally {
        this.loading = false
      }
    },

    async markRead(ids: string[]) {
      if (!ids.length) return
      const res = await markMessagesRead(ids)
      if (!res?.isSuccess()) return
      const idSet = new Set(ids)
      let affected = 0
      for (const record of this.records) {
        if (idSet.has(record.id) && record.status === 0) {
          record.status = 1
          record.readAt = new Date().toISOString()
          affected++
        }
      }
      this.unread = Math.max(0, this.unread - affected)
      void this.fetchUnreadCount()
    },

    async markAllRead() {
      const res = await markAllMessagesRead()
      if (!res?.isSuccess()) return
      for (const record of this.records) {
        if (record.status === 0) {
          record.status = 1
          record.readAt = new Date().toISOString()
        }
      }
      this.unread = 0
    },

    async clearRead() {
      const res = await clearReadMessages()
      if (!res?.isSuccess()) return
      this.records = this.records.filter((r) => r.status === 0)
      this.total = this.unread
      this.current = 1
      void this.fetchUnreadCount()
    }
  }
})
