import type { StatusTagConfig } from './types'

/** 爬取任务状态标签（带颜色） */
export const CRAWL_STATUS_TAG_LABEL: StatusTagConfig = {
  pending: { label: '待处理', labelKey: 'common.crawlStatus.pending', color: 'orange' },
  running: { label: '执行中', labelKey: 'common.crawlStatus.running', color: 'blue' },
  success: { label: '已完成', labelKey: 'common.crawlStatus.success', color: 'green' },
  failed: { label: '失败', labelKey: 'common.crawlStatus.failed', color: 'red' },
  canceled: { label: '已中断', labelKey: 'common.crawlStatus.canceled', color: 'default' }
}
