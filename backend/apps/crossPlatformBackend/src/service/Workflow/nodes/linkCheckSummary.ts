/**
 * 巡检汇总节点（业务原子，2026-10-20 P2 链接巡检样板）：
 * 对 forEach.results（每项 { item }）统计 有效/失效/异常，失效清单单列（供 AI 归因/通知下游）。
 */
import type { NodeExecutor } from '../types'
import { NodeRunError, requireConfig } from '../types'
import { LINK_STATUS } from '@/config/shareEnums'
import { resolvePath, interpolateValue } from '../utils/template'

export const linkCheckSummaryNode: NodeExecutor = {
  type: 'linkCheckSummary',
  name: '巡检汇总',
  icon: 'BarChart',
  group: 'business',
  outputHint: '{ total, valid, invalid, error, invalidItems }（invalidItems 供 AI 归因/通知）',
  configSchema: [
    { key: 'results', label: '探测结果来源', type: 'text', required: true, placeholder: '{{forEach1.results}}' }
  ],
  async run(ctx) {
    requireConfig(ctx, ['results'])
    const raw = typeof ctx.config.results === 'string' ? interpolateValue(ctx.config.results, { scope: ctx.vars }) : ctx.config.results
    const rows = resolvePath({ v: raw }, 'v')
    if (!Array.isArray(rows)) throw new NodeRunError(`汇总来源不是数组（实际 ${typeof rows}）`)
    const items = rows
      .map(r => (r && typeof r === 'object' && 'item' in r ? (r as any).item : r))
      .filter(Boolean)
    const statusOf = (i: any) => Number(i?.linkStatus)
    const invalidItems = items.filter(i => statusOf(i) === LINK_STATUS.INVALID)
    return {
      total: items.length,
      valid: items.filter(i => statusOf(i) === LINK_STATUS.VALID).length,
      invalid: invalidItems.length,
      error: items.filter(i => statusOf(i) === LINK_STATUS.ERROR).length,
      invalidItems
    }
  }
}
