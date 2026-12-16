/**
 * 取待匹配清单节点（业务原子，2026-10-21 P3 收录链）：
 * 复用 ItemAutoMatchService.listPendingItems（pending + 可匹配类型）。
 */
import type { NodeExecutor } from '../types'
import { itemAutoMatchService } from '@/service/Share/ItemAutoMatchService'

export const itemAutoMatchListNode: NodeExecutor = {
  type: 'itemAutoMatchList',
  name: '取待匹配清单',
  icon: 'FormatListNumbered',
  group: 'business',
  outputHint: '{ items, count }（items 每项含 id/title/kind/seasonNumber）',
  configSchema: [
    { key: 'limit', label: '最多多少条', type: 'number', defaultValue: 10 }
  ],
  async run(ctx) {
    const items = await itemAutoMatchService.listPendingItems(Number(ctx.config.limit || 10))
    return { items: items as unknown as Record<string, any>[], count: items.length }
  }
}
