/**
 * 同内容冗余去重定时任务（2026-10-13 用户确认常驻化）
 *
 * 每日扫描有树资源：同平台+同文件大小+同文件数+同树内首文件名（四重相同=同一文件重发）
 * 的组，保留最新活链一条，其余下架；下架原因双写 linkCheckReason 与 aiReviewResult.dedup*。
 * 判定口径与守门细节见 ContentDedupService（0 尺寸占位树不参与，防不同影片假阳性）。
 */
import { BaseJob } from './base.job'
import type { JobContext, JobResult, ConfigSchema } from '../types'
import { contentDedupService } from '@/service/Share/ContentDedupService'

export interface ContentDedupConfig {
  /** 只扫描统计不下架（诊断用） */
  dryRun: boolean
}

export class ContentDedupJob extends BaseJob {
  name = '同内容冗余去重'
  type = 'contentDedup'
  description = '每日扫描：同平台+同文件大小+同文件名（同一文件重发）的冗余链接，组内保留最新活链，其余下架并注明原因'

  async execute(config: ContentDedupConfig, context: JobContext): Promise<JobResult> {
    void context
    const { dryRun = false } = config || {}
    const groups = await contentDedupService.findRedundantGroups()
    const removable = groups.reduce((s, g) => s + g.orderedIds.length - 1, 0)
    if (dryRun) {
      return { success: true, message: `dryRun：${groups.length} 组冗余，可下架 ${removable} 条（未执行）`, data: { groups: groups.length, removable } }
    }
    const summary = await contentDedupService.run()
    if (summary.offline === 0) {
      return { success: true, message: `无冗余（扫描 ${summary.groups} 组）`, data: summary }
    }
    return { success: true, message: `去重完成：${summary.groups} 组，下架 ${summary.offline} 条（原因已写 linkCheckReason）`, data: summary }
  }

  getConfigSchema(): ConfigSchema {
    return {
      fields: [
        { key: 'dryRun', label: '只扫描不下架（诊断用）', type: 'boolean', default: false }
      ]
    }
  }
}
