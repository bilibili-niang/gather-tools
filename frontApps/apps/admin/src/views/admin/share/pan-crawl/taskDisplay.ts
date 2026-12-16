import { formatDate } from '@pkg/core'
import { bridgeT } from '@pkg/utils'
import type { PanCrawlTaskItem } from '@/api/pan-crawl'

export const formatTaskTime = (iso: string) => formatDate(iso, 'YYYY-MM-DD HH:mm')

// 任务标题：备注 > 关键词预览 > 模式名，避免定时任务清一色"定时任务触发"无法扫读
export const getTaskTitle = (task: PanCrawlTaskItem) => {
  if (task.remark) return task.remark
  if (Array.isArray(task.keywords) && task.keywords.length > 0) {
    return task.keywords.length > 1
      ? bridgeT('shareAdmin.crawl.kwMany', { first: task.keywords[0], n: task.keywords.length })
      : task.keywords[0]
  }
  return task.mode === 'manual'
    ? bridgeT('shareAdmin.crawl.manualTask')
    : bridgeT('shareAdmin.crawl.autoTask')
}
