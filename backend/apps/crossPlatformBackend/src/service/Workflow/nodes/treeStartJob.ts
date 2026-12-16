/**
 * 触发建树批次节点（业务方法节点，2026-10-22 拆分自 treeRefresh 整节点）：
 * 单一逻辑 = shareFileTreeService.startJob({ scope, limit?, before? })——批次引擎
 * （WS 进度 + 互斥复用）内聚在 service。输出 { jobId, total, reused }。
 */
import type { NodeExecutor } from '../types'
import { requireConfig } from '../types'
import { shareFileTreeService } from '@/service/Share/ShareFileTreeService'
import { interpolateText } from '../utils/template'

export const treeStartJobNode: NodeExecutor = {
  type: 'treeStartJob',
  name: '触发建树批次',
  icon: 'FolderOpenOutlined',
  group: 'business',
  outputHint: '{ jobId, total, reused }（jobId 空 = 无可处理条目或已有批次进行中）',
  configSchema: [
    {
      key: 'scope',
      label: '批次口径',
      type: 'select',
      required: true,
      defaultValue: 'noTree',
      options: [
        { label: 'noTree（从未建树）', value: 'noTree' },
        { label: 'noFid（定量补 fid）', value: 'noFid' },
        { label: 'stale（旧树重探）', value: 'stale' }
      ]
    },
    { key: 'limit', label: '定量上限（noFid 用）', type: 'number', placeholder: '如 200' },
    { key: 'before', label: '重探截止日期（stale 用，优先于 staleDays）', type: 'text', placeholder: 'YYYY-MM-DD 或 {{引用}}' },
    { key: 'staleDays', label: '重探阈值天数（stale 未传 before 时内算）', type: 'number', defaultValue: 10 }
  ],
  async run(ctx) {
    requireConfig(ctx, ['scope'])
    const scope = ctx.config.scope as 'noTree' | 'noFid' | 'stale'
    const input: Record<string, any> = { scope }
    if (ctx.config.limit !== undefined && ctx.config.limit !== null && ctx.config.limit !== '') {
      input.limit = Math.min(1000, Math.max(10, Math.floor(Number(ctx.config.limit) || 200)))
    }
    if (ctx.config.before) {
      input.before = interpolateText(String(ctx.config.before), ctx.vars)
    } else if (scope === 'stale') {
      const staleDays = Math.min(90, Math.max(1, Number(ctx.config.staleDays) || 10))
      input.before = new Date(Date.now() - staleDays * 24 * 3600 * 1000).toISOString().slice(0, 10)
    }
    const start = await shareFileTreeService.startJob(input as never)
    return { jobId: start.jobId ?? null, total: start.total ?? 0, reused: !!start.reused }
  }
}
