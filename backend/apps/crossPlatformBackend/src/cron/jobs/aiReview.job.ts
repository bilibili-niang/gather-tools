/**
 * AI 资源审查定时任务（双引擎）
 *
 * 来源：.temp/share-ai-review/ 服务端化（2026-09-14）+ 代码审查化（2026-09-15）
 * 需求：.docs/09-14/AI资源审查需求.md、.docs/09-15/AI审查代码化与多作品展示需求.md
 *
 * engine=code（默认）：CodeReviewService 纯规则审查——零 LLM 成本、零网络依赖（works 富化除外），
 *                     适合增量高频跑；code 引擎不请求 LLM，无需探活
 * engine=llm：LLM 网关四项审查 + 净化重审 + 小树 AI 判定（计费/内网通道，按 AI_REVIEW_PROVIDER）
 *
 * 流程：批量审查上架中未审资源 → 写回 share 表 aiReview* 三列；
 *       apply 时高置信违法下架 + 分类修正；进度 WS 推送 share:ai-review:<runId>:progress / :finished
 */
import { BaseJob } from './base.job'
import type { JobContext, JobResult, ConfigSchema } from '../types'
import { aiReviewService } from '@/service/Share/AiReviewService'

export interface AiReviewConfig {
  /** 审查引擎：code=纯规则零成本（默认）/ llm=LLM 网关（计费） */
  engine: 'code' | 'llm'
  /** 单次审查条数上限；0 = 不限（整轮跑完所有待审） */
  limit: number
  /** 自动处置：高置信违法下架 + 分类修正（关闭则只标记） */
  apply: boolean
  /** 条间隔毫秒（仅 llm 引擎对网关限速；code 引擎忽略） */
  intervalMs: number
  /** 指定 share id 定向重审（逗号/换行分隔；优先于 limit 候选集） */
  ids?: string
  /** 并发路数（默认 1 串行；code 引擎瓶颈在 TMDB 富化，llm 引擎瓶颈在网关 RTT） */
  concurrency?: number
}

export class AiReviewJob extends BaseJob {
  name = '资源审查'
  type = 'aiReview'
  description =
    '批量审查上架资源（分类识别/匹配校验/违法审查/作品清单识别 + TMDB 富化），结果写回 share 表 aiReview* 三列；engine=code 纯规则零成本，engine=llm 走 LLM 网关；自动处置含高置信违法下架与分类修正，tmdbMeta 永不改'

  async execute(config: AiReviewConfig, context: JobContext): Promise<JobResult> {
    void context
    const { engine = 'code', limit = 50, apply = true, intervalMs = 300, ids, concurrency } = config || {}
    const idList = (ids || '')
      .split(/[\s,，]+/)
      .map((s) => s.trim())
      .filter(Boolean)

    if (aiReviewService.isRunning()) {
      return { success: true, message: '已有资源审查任务在运行，跳过本次' }
    }

    // code 引擎瓶颈在 works 的 TMDB 富化（网络 IO），默认给 4 路并发；llm 引擎保持保守默认串行
    const effConcurrency = concurrency ?? (engine === 'code' ? 4 : 1)
    const summary = await aiReviewService.runBatch({ engine, limit, apply, intervalMs, concurrency: effConcurrency, ids: idList.length > 0 ? idList : undefined })

    if (summary.aborted) {
      throw new Error(`AI 审查熔断中止（LLM 额度/权限类错误）：已审 ${Object.values(summary.stats).reduce((a, b) => a + b, 0)}/${summary.total}`)
    }
    if (summary.total === 0) {
      return { success: true, message: '无待审条目', data: summary }
    }

    const statText = Object.entries(summary.stats)
      .map(([k, v]) => `${k}=${v}`)
      .join(' ')
    const applyText = Object.entries(summary.applied)
      .map(([k, v]) => `${k}=${v}`)
      .join(' ')
    return {
      success: true,
      message: `[${engine}] 审查完成 ${summary.total} 条：${statText}${applyText ? `；处置 ${applyText}` : ''}`,
      data: summary
    }
  }

  /** code 引擎零 LLM 依赖；llm 引擎要求 LLM 全链路可达（如内网环境无 StepFun 通道则跳过本次） */
  async preCheck(config: AiReviewConfig): Promise<boolean> {
    if ((config?.engine ?? 'code') === 'code') return true
    const { ok } = await aiReviewService.preCheck()
    return ok
  }

  getConfigSchema(): ConfigSchema {
    return {
      fields: [
        { key: 'engine', label: '审查引擎', type: 'select', default: 'code', options: [{ label: '纯规则（零成本）', value: 'code' }, { label: 'LLM 网关（计费）', value: 'llm' }] },
        { key: 'limit', label: '单次审查条数上限（0=不限）', type: 'number', default: 50, min: 0, max: 10000 },
        { key: 'apply', label: '自动处置（下架/分类修正）', type: 'boolean', default: true },
        { key: 'intervalMs', label: '条间隔毫秒（仅 LLM 引擎生效）', type: 'number', default: 1000, min: 0, max: 60000 },
        { key: 'ids', label: '指定资源 ID 重审（可选，逗号分隔，优先于条数上限）', type: 'textarea', placeholder: '如：85394d6b554b4bcfb2664b7a122d0ae9, 5f1cfd16f7944243bcee2413351ebef6' }
      ]
    }
  }
}
