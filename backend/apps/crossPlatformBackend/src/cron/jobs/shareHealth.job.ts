/**
 * 资源健康度日报定时任务（R11）
 *
 * 每日采集一份全量健康快照落 share_health_snapshot（一天一行幂等 upsert），
 * 执行结果同时进 cron_log.result（管理端 cron 页可看最近一次）。
 * 口径冻结：.docs/09-10/攒点工具需求开发文档.md §3.1
 */
import { BaseJob } from './base.job'
import type { JobContext, JobResult, ConfigSchema } from '../types'
import { shareHealthService } from '@/service/Share/ShareHealthService'

export interface ShareHealthConfig {
  /** 落库快照（关闭则只采集返回，用于临时看数） */
  snapshot: boolean
}

export class ShareHealthJob extends BaseJob {
  name = '资源健康度日报'
  type = 'shareHealth'
  description = '每日采集资源健康度快照（总量/失效率/提码率/建树率/TMDB 覆盖率/缺口），落库供管理端查看趋势'

  async execute(config: ShareHealthConfig, context: JobContext): Promise<JobResult> {
    void context
    const { snapshot = true } = config || {}

    if (!snapshot) {
      const metrics = await shareHealthService.collectMetrics()
      return { success: true, message: `仅采集（未落库）：total=${metrics.total}`, data: { metrics } }
    }

    const { statDate, metrics } = await shareHealthService.takeSnapshot()
    const { rates, gaps } = metrics
    return {
      success: true,
      message: `${statDate} 快照已落库：total=${metrics.total} 失效率=${rates.invalidRate}% 建树率=${rates.treeRate}% TMDB=${rates.tmdbRate}% 活链无树=${gaps.liveNoTree}`,
      data: { statDate, metrics }
    }
  }

  getConfigSchema(): ConfigSchema {
    return {
      fields: [
        { key: 'snapshot', label: '落库快照（关闭仅采集）', type: 'boolean', default: true }
      ]
    }
  }
}
