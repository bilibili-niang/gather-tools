/**
 * 网盘资源爬取页 spec 构建（2026-11-19 json-render 重构）
 *
 * 数据（任务列表 + 选中任务进度 + 结果列表）→ json-render flat spec。
 * spec 是纯 JSON 声明：双栏布局、任务行/进度条/结果行的渲染条件、行内事件（on.press action）
 * 全部在 spec 里表达，页面组件只负责提供数据与 action handler。
 *
 * 交互映射：
 * - 任务行点击 → selectTask（taskId 构建期静态直传）
 * - 分页 → pagePrev/pageNext 方向事件（emit 不带载荷，handler 从 store 当前页 ± 1 推算）
 */
import type { Spec } from '@pkg/json-render'
import type { PanCrawlTaskItem, PanCrawlTaskProgress, PanCrawlResourceItem } from '@/api/pan-crawl'
import { bridgeT } from '@pkg/utils'
import { formatTaskTime, getTaskTitle } from './taskDisplay'
import { PLATFORM_TAG_LABEL, platformText } from '@/constants/share'

/** spec 组装输入（与页面 computed 保持同形） */
export interface PanCrawlSpecInput {
  taskList: PanCrawlTaskItem[]
  taskTotal: number
  taskCurrent: number
  taskSize: number
  taskListLoading: boolean
  activeTaskId: string | null
  currentTask: PanCrawlTaskItem | null
  currentProgress: PanCrawlTaskProgress | null
  resources: PanCrawlResourceItem[]
  resourceTotal: number
  resourceCurrent: number
  resourceSize: number
  resourceListLoading: boolean
}

/** 执行中（进度提示判定，与旧 TaskProgress 口径一致） */
const isRunning = (progress: PanCrawlTaskProgress | null) =>
  progress?.status === 'running' || progress?.status === 'pending'

/** 空态文案透出去重语义：提取了但全与库内重复时，不再笼统说「未命中」（沿用旧 ResourceTable 口径） */
const emptyResultText = (progress: PanCrawlTaskProgress | null): string => {
  const extracted = progress?.extractedCount ?? 0
  const duplicate = progress?.duplicateCount ?? 0
  if (extracted > 0 && duplicate > 0) {
    return bridgeT('shareAdmin.crawl.extractedSummary', { extracted, duplicate })
  }
  return bridgeT('shareAdmin.crawl.emptyResult')
}

/**
 * 构建 pan-crawl 页双栏 workspace spec
 * @param input 页面数据快照
 */
export const buildPanCrawlSpec = (input: PanCrawlSpecInput): Spec => {
  const elements: Spec['elements'] = {}

  // ---------- 左栏：任务记录 ----------
  const taskKeys: string[] = []
  for (const task of input.taskList) {
    const key = `task-${task.id}`
    elements[key] = {
      type: 'TaskItem',
      props: {
        taskId: task.id,
        title: getTaskTitle(task),
        createdAt: formatTaskTime(task.createdAt),
        extractedCount: task.extractedCount,
        importedCount: task.importedCount,
        status: task.status,
        active: input.activeTaskId === task.id,
      },
      on: { press: { action: 'selectTask', params: { taskId: task.id } } },
    }
    taskKeys.push(key)
  }

  elements['task-list'] = {
    type: 'TaskListPanel',
    props: {
      total: input.taskTotal,
      current: input.taskCurrent,
      size: input.taskSize,
      loading: input.taskListLoading,
    },
    children: taskKeys,
    on: {
      pagePrev: { action: 'taskPagerPrev', params: {} },
      pageNext: { action: 'taskPagerNext', params: {} },
    },
  }

  // ---------- 右上：任务进度 ----------
  const progress = input.currentProgress
  const percent = progress?.totalKeywords
    ? Math.min(100, Math.round((progress.processedKeywords / progress.totalKeywords) * 100))
    : 0

  elements['progress-panel'] = {
    type: 'ProgressPanel',
    props: {
      hasTask: !!input.activeTaskId,
      // 选中任务但进度尚未返回：加载态，避免闪现空态（沿用旧 TaskProgress 口径）
      progressLoading: !!input.activeTaskId && !progress,
      title: input.currentTask ? getTaskTitle(input.currentTask) : bridgeT('shareAdmin.crawl.taskDetail'),
      createdAt: input.currentTask ? formatTaskTime(input.currentTask.createdAt) : null,
      status: progress?.status ?? 'pending',
      processedKeywords: progress?.processedKeywords ?? 0,
      totalKeywords: progress?.totalKeywords ?? 0,
      percent,
      importedCount: progress?.importedCount ?? 0,
      extractedCount: progress?.extractedCount ?? 0,
      duplicateCount: progress?.duplicateCount ?? 0,
      successCount: progress?.successCount ?? 0,
      failCount: progress?.failCount ?? 0,
      errorMessage: input.currentTask?.errorMessage ?? null,
      runningHint: !input.currentTask?.errorMessage && isRunning(progress),
      // 零提取但关键词全成功的调优提示（沿用旧 TaskProgress 口径）
      zeroYieldHint:
        !input.currentTask?.errorMessage &&
        progress?.status === 'success' &&
        progress.successCount > 0 &&
        progress.extractedCount === 0 &&
        progress.importedCount === 0 &&
        progress.duplicateCount === 0,
    },
  }

  // ---------- 右下：爬取结果 ----------
  const selected = !!input.activeTaskId
  elements['resource-panel'] = {
    type: 'ResourceListPanel',
    props: {
      selected,
      total: input.resourceTotal,
      current: input.resourceCurrent,
      size: input.resourceSize,
      loading: input.resourceListLoading,
      emptyText: emptyResultText(progress),
      rows: input.resources.map(r => {
        const label = PLATFORM_TAG_LABEL[r.platform]
        return {
          id: r.id,
          title: r.title,
          searchQuery: r.searchQuery ?? null,
          platformLabel: platformText(r.platform, bridgeT),
          platformColor: label?.color ?? 'default',
          url: r.url,
        }
      }),
    },
    on: {
      pagePrev: { action: 'resourcePagerPrev', params: {} },
      pageNext: { action: 'resourcePagerNext', params: {} },
    },
  }


  // ---------- 双栏 workspace ----------
  elements.workspace = {
    type: 'Workspace',
    props: {},
    slots: { tasks: ['task-list'], detail: ['progress-panel', 'resource-panel'] },
  }

  return { root: 'workspace', elements }
}
