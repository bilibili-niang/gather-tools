/**
 * useAiReview - 「AI 识别」状态机（自 ShareResourceActions/index.tsx 原样迁出的组合函数）
 *
 * 定向触发 LLM 审查（GLM/StepFun 等通道，后端 env 决定），异步任务：
 * WS share:ai-review:<runId>:finished 汇总（识别内容类型/works 收录/证据落 aiReviewResult）。
 *
 * 单实例语义：必须在宿主 setup 顶层调用一次——同一组件实例只建一份 runner，
 * dropdown 与 buttons 双形态共用同一 aiReviewing/openAiReview；组件卸载自动退订 WS。
 *
 * 收尾可靠性（2026-12-13 修复 toast 永久占位）：
 * - duration:0 的 loading toast 必须显式关闭；WS 事件总线无重放，:finished 可能早于订阅发布而丢失，
 *   故叠加「user-message 完成回执」第二重信号，两条链路取先到者，settle 幂等只生效一次。
 * - 组件卸载时若任务未收尾，销毁 toast 并退订，避免人离开后 toast 永久转圈。
 */
import { onBeforeUnmount, ref } from 'vue'
import { useRouter } from 'vue-router'
import { useUserStore } from '@pkg/core'
import { message } from '@pkg/ui'
import { realtimeClient } from '@/services/realtimeClient'
import { adminAiReviewShare, adminGetShareDetail } from '@/api/share'
import { taskEventKey } from '@/constants/share'
import type { UserMessageItem } from '@/api/message'

export interface UseAiReviewOptions {
  /** 资源 id 取值器：触发时与 WS 回调内各自求值，保持原 props.record.id 读取时序 */
  recordId: () => string
  /** 识别完成后是否跳转到资源当前归属的作品页（作品页宿主传 true） */
  navigateToWorkAfterAiReview: () => boolean
  /** 任一操作成功后的宿主刷新回调（等价原 emitChanged） */
  onChanged: () => void
}

export function useAiReview(options: UseAiReviewOptions) {
  const { recordId, navigateToWorkAfterAiReview, onChanged } = options
  const router = useRouter()

  // ---- AI 识别（2026-10-05）：定向触发 LLM 审查（GLM/StepFun 等通道，后端 env 决定）----
  // 异步任务：WS share:ai-review:<runId>:progress / :finished 汇总（识别内容类型/works 收录/证据落 aiReviewResult）
  const aiReviewing = ref(false)
  let aiReviewUnsubFinished: (() => void) | null = null
  let aiReviewUnsubReceipt: (() => void) | null = null
  let aiReviewTimer: ReturnType<typeof setTimeout> | undefined
  let toastKey: string | null = null
  /** 幂等门闩：:finished 与 user-message 回执谁先到谁收尾，另一条被忽略 */
  let settled = false

  const clearTimers = () => {
    clearTimeout(aiReviewTimer)
    aiReviewTimer = undefined
  }

  const teardownAiReviewWs = () => {
    aiReviewUnsubFinished?.()
    aiReviewUnsubReceipt?.()
    aiReviewUnsubFinished = null
    aiReviewUnsubReceipt = null
    clearTimers()
  }

  /**
   * 统一收尾：所有出口（成功 / 失败 / 无内容 / 超时）共用一个幂等函数，
   * 保证「关 toast + 退订 + 复位状态」三步永不遗漏（根因：原先多处只改状态不清 toast）。
   */
  const settle = (final: { type: 'success' | 'info' | 'error'; content: string; refresh: boolean }) => {
    if (settled) return
    settled = true
    teardownAiReviewWs()
    if (toastKey) {
      // success/error/info 同 key 覆盖 loading；info/error 用默认时长自动消失，success 4s
      message[final.type]({
        content: final.content,
        key: toastKey,
        ...(final.type === 'success' ? { duration: 4 } : {})
      })
      toastKey = null
    }
    aiReviewing.value = false
    if (final.refresh) onChanged()
  }

  const openAiReview = () => {
    if (aiReviewing.value) return
    aiReviewing.value = true
    settled = false
    const key = `share-resource-actions:ai-review:${recordId()}`
    toastKey = key
    message.loading({ content: 'AI 识别中（LLM 后台分析内容并收录作品信息）…', key, duration: 0 })

    // 安全超时：单资源 LLM 审查正常 1-3 分钟，5 分钟兜底解除占用
    aiReviewTimer = setTimeout(() => {
      settle({
        type: 'error',
        content: 'AI 识别超时未完成，请稍后查看审查状态或重试',
        refresh: true // 转后台兜底：刷新数据，避免界面停留旧态
      })
    }, 5 * 60 * 1000)

    adminAiReviewShare(recordId())
      .then((res) => {
        // 失败 toast 已由 api 层统一提示；这里销毁 loading 占位并复位占用状态
        if (!res?.isSuccess()) {
          settle({ type: 'info', content: 'AI 识别未完成，请重试', refresh: false })
          return
        }
        const runId = res.getData()?.runId
        if (!runId) {
          settle({ type: 'info', content: '没有需要识别的内容', refresh: false })
          return
        }

        // 信号 1：任务汇总 WS（正常路径）
        aiReviewUnsubFinished = realtimeClient.subscribe(
          taskEventKey.aiReview(runId, 'finished'),
          (event: any) => {
            const s = event?.data ?? event
            const parts: string[] = []
            for (const [k, v] of Object.entries(s?.stats ?? {})) parts.push(`${k} ${v}`)
            settle({
              type: 'success',
              content: `AI 识别完成（共 ${s?.total ?? 1} 条${parts.length ? '：' + parts.join('，') : ''}）`,
              refresh: true
            })
            // 识别可能改变作品分组（误配纠正/works 收录）——作品页宿主跳转到资源当前归属的作品页
            if (navigateToWorkAfterAiReview()) {
              void (async () => {
                const detail = await adminGetShareDetail(recordId())
                const workId = (detail?.isSuccess() ? detail.getData()?.shareItems ?? [] : [])[0]?.workId
                if (workId) void router.push(`/share/work/${workId}`)
              })()
            }
          }
        )

        // 信号 2：user-message 完成回执（兜底）。
        // 任务完成的落库消息走常驻的 user-message:{userId} 订阅，不经 :finished——
        // 若 :finished 因 WS 断线/无重放丢失，这条仍能在完成时关闭 toast。
        const userId = String(useUserStore().userInfo?.id || '')
        if (userId) {
          aiReviewUnsubReceipt = realtimeClient.subscribe(`user-message:${userId}`, (event: any) => {
            const msg = (event?.data ?? event) as UserMessageItem
            if (msg?.type !== 'ai-review' || msg?.jobId !== runId) return
            if (!/完成|失败|中断/.test(String(msg?.title || ''))) return
            settle({
              type: 'success',
              content: String(msg?.content || 'AI 识别已完成'),
              refresh: true
            })
          })
        }
      })
      .catch(() => {
        // 极端：then 内抛错也要收尾，绝不留常驻 toast
        settle({ type: 'error', content: 'AI 识别未成功启动，请重试', refresh: false })
      })
  }

  // 组件卸载自动退订 + 销毁未收尾的 toast（原实现只退订、不清 toast → 人离开后永久转圈）
  onBeforeUnmount(() => {
    teardownAiReviewWs()
    if (toastKey) {
      message.destroy(toastKey)
      toastKey = null
    }
    aiReviewing.value = false
  })

  return { aiReviewing, openAiReview }
}
