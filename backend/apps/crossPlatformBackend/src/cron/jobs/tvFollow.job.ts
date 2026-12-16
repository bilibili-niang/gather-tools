/**
 * 剧集追更定时任务（R2）
 *
 * 每日一轮：选最久未查的 batchLimit 部活链剧集比对 TMDB 集数，发现新集搜同平台资源入库。
 * **默认停用**（seed enabled=false）——追更产生 TMDB API 调用与真实搜索写库，管理员确认后手动启用。
 * 配额设计：24h × 默认 10 部 → 100 部剧集 10 天轮完一圈（batchLimit 可在管理页调大）。
 * 来源：.docs/09-10/攒点工具需求开发文档.md §5.2
 */
import { BaseJob } from './base.job'
import type { JobContext, JobResult, ConfigSchema } from '../types'
import { tmdbFollowService } from '@/service/Share/TmdbFollowService'

export interface TvFollowConfig {
  /** 单轮检查剧集数（TMDB 配额分批轮询） */
  batchLimit: number
}

export class TvFollowJob extends BaseJob {
  name = '剧集追更'
  type = 'tvFollow'
  description = '比对 TMDB 最新集数与本地文件树进度，发现新集自动搜索收录（宁漏不误判，冷却由轮询状态控制）'

  async execute(config: TvFollowConfig, context: JobContext): Promise<JobResult> {
    void context
    const report = await tmdbFollowService.followBatch(Number(config?.batchLimit) || 10)

    if (!report.attempted) {
      return { success: true, message: '本轮无追更候选（无活链剧集资源）', data: report }
    }
    if (!report.withNewEpisodes) {
      return { success: true, message: `检查 ${report.attempted} 部剧集，均无新集`, data: report }
    }
    const okTitles = report.items.filter(i => i.ok && i.hasNew).map(i => i.title).join('、')
    return {
      success: true,
      message: `检查 ${report.attempted} 部，发现新集 ${report.withNewEpisodes} 部，收录成功 ${report.succeeded} 部${okTitles ? `：${okTitles}` : ''}`,
      data: report
    }
  }

  getConfigSchema(): ConfigSchema {
    return {
      fields: [
        { key: 'batchLimit', label: '单轮检查剧集数', type: 'number', default: 10, min: 1, max: 50 }
      ]
    }
  }
}
