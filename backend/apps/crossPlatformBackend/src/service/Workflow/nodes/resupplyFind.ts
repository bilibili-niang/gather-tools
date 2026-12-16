/**
 * 找补货候选节点（业务原子，2026-10-20 P3）：复用 ShareResupplyService.findCandidates。
 * 输出数组供 forEach + 「单条补货」消费。
 */
import type { NodeExecutor } from '../types'
import { shareResupplyService } from '@/service/Share/ShareResupplyService'

export const resupplyFindNode: NodeExecutor = {
  type: 'resupplyFind',
  name: '找补货候选',
  icon: 'SearchOutlined',
  group: 'business',
  outputHint: '{ candidates, count }（失效且过冷却期的换源候选）',
  configSchema: [
    { key: 'limit', label: '最多多少条', type: 'number', defaultValue: 5 }
  ],
  async run(ctx) {
    const candidates = await shareResupplyService.findCandidates(Math.min(Math.max(1, Number(ctx.config.limit || 5)), 20))
    return { candidates: candidates as unknown as Record<string, any>[], count: candidates.length }
  }
}
