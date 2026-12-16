import { useI18n } from 'vue-i18n'
import { useShareAsyncJob } from './useShareAsyncJob'
import {
  adminLinkCheck,
  type LinkCheckParams,
  type LinkCheckProgress,
  type LinkCheckSummary,
} from '@/api/share'
import { WS_TOPIC_PREFIX } from '@/constants/share'

/**
 * share 域链接检测任务（单条/批量共用）
 *
 * 自 list 页 useShareJobs 抽出（2026-11-24）：条目管理成员资源弹窗也要触发
 * 「检测此链接」，同参配置收敛为单一来源，避免两个页面各配一份 useShareAsyncJob。
 * 统一「HTTP 秒回 jobId → WS 进度 → 安全超时转后台」模式（见 useShareAsyncJob）。
 */
export interface UseShareLinkCheckOptions {
  /** 任务正常完成后回调（宿主刷新数据）；超时转后台时不回调 */
  onFinished?: () => void
}

export const useShareLinkCheck = (options: UseShareLinkCheckOptions = {}) => {
  // 调用方均在 setup；t 闭包供 WS 进度事件与 toast 时求值
  const { t } = useI18n()
  let linkCheckParams: LinkCheckParams | null = null
  const linkCheckJob = useShareAsyncJob<
    LinkCheckProgress['summary'],
    Omit<LinkCheckSummary, 'total'>
  >({
    msgKey: 'admin-share-link-check',
    emptyMessage: t('shareAdmin.jobs.linkEmpty'),
    runningLabel: t('shareAdmin.jobs.linkRunning'),
    topicPrefix: WS_TOPIC_PREFIX.linkCheck,
    estimateMsPerItem: 15_000,
    bufferMs: 30_000,
    start: () => adminLinkCheck(linkCheckParams!),
    formatProgress: (summary, current, total) =>
      t('shareAdmin.jobs.linkProgress', {
        current,
        total,
        valid: summary.valid,
        invalid: summary.invalid,
        error: summary.error,
      }),
    formatDone: (summary, total) =>
      t('shareAdmin.jobs.linkDone', {
        valid: summary.valid,
        invalid: summary.invalid,
        error: summary.error,
        total,
      }),
    onFinished: () => options.onFinished?.(),
  })

  /** 通用入口：list 页批量（scope=pending）与单条共用 */
  const startLinkCheck = (params: LinkCheckParams) => {
    linkCheckParams = params
    return linkCheckJob.run()
  }

  /** 单条便捷入口：传资源 id（详情弹窗「检测此链接」/列表行内按钮） */
  const handleLinkCheck = (shareId: string) => startLinkCheck({ ids: [shareId] })

  return { startLinkCheck, handleLinkCheck, active: linkCheckJob.active }
}
