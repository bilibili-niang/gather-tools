/**
 * 市场研判命中回填定时任务（市场情报自动化 Workflow，需求 §10 / 附录 C.4）
 *
 * 每日 16:30：am 行用当日基准快照回填 actual/hit；pm 行（昨晚 21 点产出）用历史日期基准快照回填。
 * 命中基准：tech=1.000688 科创50指数 ｜ bond_dividend_lowvol=2.H30269 红利低波指数（快照缺失 → skipped 不写错值）。
 */
import { BaseJob } from './base.job'
import type { JobContext, JobResult, ConfigSchema } from '../types'
import MarketService from '@/service/Market/MarketService'

export interface MarketOutlookBackfillConfig {
  /** 只统计待回填数量不写库（诊断用） */
  dryRun: boolean
}

export class MarketOutlookBackfillJob extends BaseJob {
  name = '市场研判命中回填'
  type = 'marketOutlookBackfill'
  description =
    '每日 16:30 回填研判命中：am 行当日基准涨跌幅、pm 行历史日期基准涨跌幅；基准=科创50指数/红利低波指数当日已落库快照，缺失记 skipped 不写错值'

  async execute(config: MarketOutlookBackfillConfig, context: JobContext): Promise<JobResult> {
    void context
    const { dryRun = false } = config || {}
    const svc = new MarketService()
    const out = await svc.backfillOutcomes({ dryRun })
    // B1 事件后验追踪（T+1/T+3/T+5）与研判回填同轮执行——行情定格后语义一致（2026-11-11）
    const follow = await svc.backfillEventFollowups({ dryRun })
    const followMsg = follow.filled ? `；事件后验回填 ${follow.filled} 条` : ''
    if (dryRun) {
      return { success: true, message: out.details.join('；') + followMsg, data: { out, follow } }
    }
    return {
      success: true,
      message: `回填 ${out.filled} 条、跳过 ${out.skipped} 条（缺基准快照）${out.details.length ? '：' + out.details.join('；') : ''}${followMsg}`,
      data: { out, follow }
    }
  }

  getConfigSchema(): ConfigSchema {
    return {
      fields: [{ key: 'dryRun', label: '只统计不写入（诊断用）', type: 'boolean', default: false }]
    }
  }
}
