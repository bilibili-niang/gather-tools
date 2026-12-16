/**
 * 失效自动换源定时任务（R1）
 *
 * 每日一轮：对失效且有 TMDB 元数据的 crawl 资源，以官方标题搜同平台替代链接，
 * 经 persistResource 管线入库为新行（多版本并存，旧行不动）。
 * **默认停用**（seed enabled=false）——换源产生真实搜索请求与写库，管理员确认稳定后手动启用。
 * 冷却与候选口径见 ShareResupplyService；单轮上限由 config.batchLimit 控制（默认 3）。
 * 来源：.docs/09-10/攒点工具需求开发文档.md §5.1
 */
import { BaseJob } from './base.job'
import type { JobContext, JobResult, ConfigSchema } from '../types'
import { shareResupplyService } from '@/service/Share/ShareResupplyService'

export interface ResupplyConfig {
  /** 单轮换源上限（条） */
  batchLimit: number
}

export class ResupplyJob extends BaseJob {
  name = '失效自动换源'
  type = 'resupply'
  description = '对失效且有 TMDB 元数据的资源自动搜索同平台替代链接并入库（多版本并存，冷却 7 天）'

  async execute(config: ResupplyConfig, context: JobContext): Promise<JobResult> {
    void context
    const report = await shareResupplyService.resupplyBatch(Number(config?.batchLimit) || 3)

    if (!report.attempted) {
      return { success: true, message: '本轮无换源候选（失效资源均在冷却期或无 TMDB 元数据）', data: report }
    }

    const okTitles = report.items.filter(i => i.ok).map(i => i.title).join('、')
    return {
      success: true,
      message: `换源 ${report.succeeded}/${report.attempted} 成功${okTitles ? `：${okTitles}` : ''}`,
      data: report
    }
  }

  getConfigSchema(): ConfigSchema {
    return {
      fields: [
        { key: 'batchLimit', label: '单轮换源上限（条）', type: 'number', default: 3, min: 1, max: 20 }
      ]
    }
  }
}
