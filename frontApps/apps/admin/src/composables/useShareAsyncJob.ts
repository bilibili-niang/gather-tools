import { onBeforeUnmount, ref } from 'vue'
import { message } from '@pkg/ui'
import { useI18n } from 'vue-i18n'
import { realtimeClient, type RealtimeEvent } from '@/services/realtimeClient'

/**
 * share 域异步任务 composable（链接检测 / TMDB 匹配共用）
 *
 * 统一封装「HTTP 触发秒回 jobId → WS 逐条推进度 → 安全超时转后台」模式：
 * - 模块级 active 标志防并发重入
 * - 固定 key 复用同一条 loading toast，结束/退出时销毁
 * - 安全超时：WS 事件总线无重放，断线期间事件会丢；超时后解除占用并提示
 *   已转后台（服务端任务继续跑完写库，结果由宿主刷新后可见）
 * - 组件卸载时自动退订
 */
export interface ShareAsyncJobOptions<P, S> {
  /** toast 固定 key（复用同一条提示） */
  msgKey: string
  /** start 返回空 jobId 时的提示文案 */
  emptyMessage: string
  /** 进行中文案前缀，如「链接检测中」 */
  runningLabel: string
  /** 触发任务（HTTP，秒回 jobId）。可直接返回 API 层响应（ResponseBody/reqResolve 包装均可，内部归一化解包） */
  start: () => Promise<unknown>
  /** WS topic 前缀，如 share:link-check（实际 topic: {prefix}:{jobId}:progress|finished） */
  topicPrefix: string
  /** 单条预估耗时 ms（安全超时 = total * estimate + buffer） */
  estimateMsPerItem: number
  /** 安全超时缓冲 ms */
  bufferMs: number
  formatProgress: (summary: P, current: number, total: number, step?: ProgressStepHint) => string
  formatDone: (summary: S, total: number) => string
  /** 任务正常完成后回调（宿主刷新数据）；超时转后台时不回调 */
  onFinished?: () => void
}


/** 归一化 start 返回：兼容 ResponseChain（isSuccess 判定 + getData 解包）与已解包的 {jobId,total} */
const extractJobStart = (res: unknown): { jobId?: string; total?: number } | null | undefined => {
  if (res == null) return res as null | undefined
  const withChain = res as { isSuccess?: () => boolean; getData?: () => unknown }
  if (typeof withChain.getData === 'function') {
    if (typeof withChain.isSuccess === 'function' && !withChain.isSuccess()) return null
    return withChain.getData() as { jobId?: string; total?: number } | null | undefined
  }
  return res as { jobId?: string; total?: number }
}

/** 步骤级进度提示（0925）：TMDB 匹配在单条处理中途推 step/stepLabel，普通逐条事件不带这两个字段 */
export interface ProgressStepHint {
  step?: string
  stepLabel?: string
  title?: string
}

// P/S 约束用 object 而非 Record<string, unknown>：interface 类型无隐式索引签名不满足 Record 约束，
// P/S 仅作为 WS 事件/格式化回调的参数类型使用，放宽到 object 不影响运行时
export function useShareAsyncJob<P extends object, S extends object>(
  options: ShareAsyncJobOptions<P, S>
) {
  // 调用方均在 setup（页面/弹窗装配期）；闭包 t 供 toast 触发时求值
  const { t } = useI18n()
  const active = ref(false)
  let unsubs: Array<() => void> = []
  let timeoutTimer: ReturnType<typeof setTimeout> | null = null

  const teardown = (closeToast: boolean) => {
    unsubs.forEach(unsub => unsub())
    unsubs = []
    if (timeoutTimer) clearTimeout(timeoutTimer)
    timeoutTimer = null
    if (closeToast) message.destroy(options.msgKey)
    active.value = false
  }

  onBeforeUnmount(() => teardown(true))

  const run = async () => {
    if (active.value) {
      message.warning(t('shareAdmin.jobs.alreadyRunning', { label: options.runningLabel.replace(/中$/, '') }))
      return
    }
    active.value = true
    // api 层已挂 reqToast：失败 toast 后 resolve null，这里静默退出（补提示会双弹）
    const raw = await options.start()
    if (raw == null) {
      active.value = false
      return
    }
    const start = extractJobStart(raw)
    if (!start?.jobId) {
      message.info(options.emptyMessage)
      active.value = false
      return
    }
    const total = start.total ?? 1
    message.loading({ key: options.msgKey, content: `${options.runningLabel} 0/${total}…`, duration: 0 })
    timeoutTimer = setTimeout(() => {
      teardown(true)
      message.info(t('shareAdmin.jobs.toBackground'))
    }, total * options.estimateMsPerItem + options.bufferMs)
    unsubs = [
      realtimeClient.subscribe(
        `${options.topicPrefix}:${start.jobId}:progress`,
        (event: RealtimeEvent<{ current: number; total: number; summary: P } & ProgressStepHint>) => {
          const p = event.data
          message.loading({
            key: options.msgKey,
            content: options.formatProgress(p.summary, p.current, p.total, p),
            duration: 0
          })
        }
      ),
      realtimeClient.subscribe(
        `${options.topicPrefix}:${start.jobId}:finished`,
        (event: RealtimeEvent<S & { total: number }>) => {
          const s = event.data
          teardown(false)
          message.success({
            key: options.msgKey,
            content: options.formatDone(s, s.total),
            duration: 5
          })
          options.onFinished?.()
        }
      )
    ]
  }

  return { run, active }
}
