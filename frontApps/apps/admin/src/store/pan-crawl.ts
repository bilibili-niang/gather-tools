/**
 * Pan Crawl Pinia Store
 *
 * 管理网盘资源爬取任务、进度轮询与结果列表
 */

import { defineStore } from 'pinia'
import { WS_EVENT, buildEventKey, type WsPanCrawlPhase } from '@zandian/contracts'
import { realtimeClient, type RealtimeEvent } from '@/services/realtimeClient'
import {
  listPanCrawlTasks,
  createPanCrawlTask,
  getPanCrawlTask,
  getPanCrawlTaskProgress,
  listPanCrawlResources,
  type PanCrawlTaskItem,
  type PanCrawlTaskProgress,
  type PanCrawlResourceItem,
  type CreatePanCrawlTaskParams,
  type ResourceListParams
} from '@/api/pan-crawl'

/** 轮询句柄与 WS 退订函数：非序列化对象，留模块级（Pinia state 只放可序列化数据，避免 devtools 快照噪音） */
let progressTimer: ReturnType<typeof setInterval> | null = null
let realtimeUnsubscribers: Array<() => void> = []

interface PanCrawlState {
  taskList: PanCrawlTaskItem[]
  taskTotal: number
  taskCurrent: number
  taskSize: number
  /** 当前高亮选中的任务（创建/点击/翻页都从这里走，避免页面局部状态与 store 脱节 */
  activeTaskId: string | null
  currentTaskId: string | null
  currentTask: PanCrawlTaskItem | null
  currentProgress: PanCrawlTaskProgress | null
  resources: PanCrawlResourceItem[]
  resourceTotal: number
  resourceCurrent: number
  resourceSize: number
  taskListLoading: boolean
  resourceListLoading: boolean
  submitting: boolean
  realtimeConnected: boolean
}

/** 进度未到终态（success/failed/canceled 之外）= 仍在执行；参数显式注解绕开 Pinia 对 state 的 null 收窄推断 */
const isRunningProgress = (progress: PanCrawlTaskProgress | null): progress is PanCrawlTaskProgress =>
  progress !== null && !['success', 'failed', 'canceled'].includes(progress.status)

export const usePanCrawlStore = defineStore('pan-crawl', {
  state: (): PanCrawlState => ({
    taskList: [],
    taskTotal: 0,
    taskCurrent: 1,
    taskSize: 20,
    activeTaskId: null,
    currentTaskId: null,
    currentTask: null,
    currentProgress: null,
    resources: [],
    resourceTotal: 0,
    resourceCurrent: 1,
    resourceSize: 20,
    taskListLoading: false,
    resourceListLoading: false,
    submitting: false,
    realtimeConnected: false
  }),

  actions: {
    async fetchTaskList(params: Record<string, any> = {}) {
      this.taskListLoading = true
      try {
        const res = await listPanCrawlTasks({
          current: this.taskCurrent,
          size: this.taskSize,
          ...params
        })
        if (res?.isSuccess()) {
          const data = res.getData()
          this.taskList = data?.records || []
          this.taskTotal = data?.total || 0
          this.taskCurrent = data?.current || 1
          this.taskSize = data?.size || 20
        }
      } finally {
        this.taskListLoading = false
      }
    },

    async submitCreateTask(data: CreatePanCrawlTaskParams) {
      this.submitting = true
      try {
        const res = await createPanCrawlTask(data)
        if (res?.isSuccess()) {
          const data = res.getData()
          if (data?.id) {
            await this.selectTask(data.id, data)
            await this.fetchTaskList()
          }
        }
        return res
      } finally {
        this.submitting = false
      }
    },

    clearRealtimeSubscriptions() {
      realtimeUnsubscribers.forEach(unsubscribe => unsubscribe())
      realtimeUnsubscribers = []
      this.realtimeConnected = false
    },

    subscribeTaskRealtime(taskId: string) {
      this.clearRealtimeSubscriptions()
      const handleProgress = (event: RealtimeEvent<PanCrawlTaskProgress>) => {
        this.currentProgress = event.data
        this.currentTask = this.currentTask ? { ...this.currentTask, ...event.data } : this.currentTask
      }
      const handleResource = () => {
        void this.fetchResources({ taskId })
      }
      const handleFinished = async (event: RealtimeEvent<PanCrawlTaskProgress>) => {
        this.currentProgress = event.data
        this.stopProgressPolling()
        await this.fetchTask(taskId)
        await this.fetchResources({ taskId })
        // 同步刷新任务列表，否则列表里的状态/计数停留在"执行中"
        await this.fetchTaskList()
      }
      // 订阅 key 派生自 contracts 真源（总案 P3：删手拼字符串，phase 新增时前端编译期感知）
      const taskKey = (phase: WsPanCrawlPhase) => buildEventKey(`${WS_EVENT.PAN_CRAWL}:task`, taskId, phase)
      realtimeUnsubscribers = [
        realtimeClient.subscribe(taskKey('progress'), handleProgress),
        realtimeClient.subscribe(taskKey('status'), handleProgress),
        realtimeClient.subscribe(taskKey('resource'), handleResource),
        realtimeClient.subscribe(taskKey('finished'), handleFinished)
      ]
      this.realtimeConnected = true
    },

    async selectTask(taskId: string, task?: PanCrawlTaskItem) {
      this.stopProgressPolling()
      this.clearRealtimeSubscriptions()
      this.activeTaskId = taskId
      this.currentTaskId = taskId
      this.currentTask = task || null
      this.currentProgress = null
      // 切任务必须回到第 1 页，否则残留上一任务的页码会查到空列表
      this.resourceCurrent = 1
      this.resources = []
      this.resourceTotal = 0
      if (!task) await this.fetchTask(taskId)
      await this.fetchProgress(taskId)
      await this.fetchResources({ taskId })
      this.subscribeTaskRealtime(taskId)
      // Pinia 对 currentProgress 的推断异常（this.currentProgress 被推成纯 null，局部 const 连显式注解
      // 都会被初始化表达式收窄回 never），判定逻辑移入 isRunningProgress 谓词、以参数注解表达
      if (isRunningProgress(this.currentProgress) && realtimeClient.getState() !== 'open') {
        this.startProgressPolling(taskId)
      }
    },

    async fetchTask(taskId: string) {
      const res = await getPanCrawlTask(taskId)
      if (res?.isSuccess()) {
        this.currentTaskId = taskId
        this.currentTask = res.getData()
      }
      return res?.getData() || null
    },

    async fetchProgress(taskId: string) {
      const res = await getPanCrawlTaskProgress(taskId)
      if (res?.isSuccess()) {
        this.currentProgress = res.getData()
      }
      return res?.getData() || null
    },

    startProgressPolling(taskId: string) {
      this.stopProgressPolling()
      this.currentTaskId = taskId
      progressTimer = setInterval(async () => {
        try {
          const progress = await this.fetchProgress(taskId)
          if (progress && ['success', 'failed', 'canceled'].includes(progress.status)) {
            this.stopProgressPolling()
            await this.fetchTask(taskId)
            await this.fetchResources({ taskId })
          }
        } catch {
          // 轮询失败时不做阻断
        }
      }, 3000)
    },

    stopProgressPolling() {
      if (progressTimer) {
        clearInterval(progressTimer)
        progressTimer = null
      }
    },

    async fetchResources(params: ResourceListParams = {}) {
      this.resourceListLoading = true
      try {
        const res = await listPanCrawlResources({
          current: this.resourceCurrent,
          size: this.resourceSize,
          ...params
        })
        if (res?.isSuccess()) {
          const data = res.getData()
          this.resources = data?.records || []
          this.resourceTotal = data?.total || 0
          this.resourceCurrent = data?.current || 1
          this.resourceSize = data?.size || 20
        }
      } finally {
        this.resourceListLoading = false
      }
    },

    async changeResourcePage(current: number) {
      // 同任务列表：页码随请求传入，成功后由响应回写，避免失败时页码与列表错位
      await this.fetchResources({ current, ...(this.currentTaskId ? { taskId: this.currentTaskId } : {}) })
    }
  }
})
