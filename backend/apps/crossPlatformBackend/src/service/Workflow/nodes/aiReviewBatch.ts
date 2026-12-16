/**
 * AI 审查批次节点（业务方法节点，2026-10-22 拆分自 aiReview 整节点，job 级复刻）：
 * 单一逻辑 = isRunning 互斥 → preCheck → aiReviewService.runBatch（与 AiReviewJob 同参同默认值）。
 * 与既有 aiReview 节点（收录链指定 ids 版）分工：本节点无 ids，按 limit 批量扫上架资源。
 * 互斥命中输出 { skipped: true }（对齐 job 跳过语义）。
 */
import type { NodeExecutor } from '../types'
import { aiReviewService } from '@/service/Share/AiReviewService'

export const aiReviewBatchNode: NodeExecutor = {
  type: 'aiReviewBatch',
  name: 'AI 审查批次',
  icon: 'SafetyOutlined',
  group: 'business',
  outputHint: '{ skipped? } 或 { total, passed, applyText, ... }（runBatch 汇总）',
  configSchema: [
    {
      key: 'engine',
      label: '审查引擎',
      type: 'select',
      defaultValue: 'code',
      options: [
        { label: 'code（纯规则零成本）', value: 'code' },
        { label: 'llm（LLM 网关计费）', value: 'llm' }
      ]
    },
    { key: 'limit', label: '单批条数', type: 'number', defaultValue: 50 },
    { key: 'apply', label: '自动处置（高置信违法下架/分类修正）', type: 'boolean', defaultValue: true },
    { key: 'intervalMs', label: '条间间隔（ms）', type: 'number', defaultValue: 300 }
  ],
  async run(ctx) {
    const engine = ctx.config.engine === 'llm' ? 'llm' : 'code'
    if (aiReviewService.isRunning()) return { skipped: true }
    if (engine === 'llm') {
      const { ok } = await aiReviewService.preCheck()
      if (!ok) throw new Error('LLM 通道预检失败（AI_REVIEW_* 配置检查）')
    }
    const summary = await aiReviewService.runBatch({
      engine,
      limit: Number(ctx.config.limit) || 50,
      apply: ctx.config.apply !== false && ctx.config.apply !== 'false',
      intervalMs: Number(ctx.config.intervalMs) || 300,
      concurrency: engine === 'code' ? 4 : 1
    })
    return { skipped: false, ...(summary as unknown as Record<string, any>) }
  }
}
