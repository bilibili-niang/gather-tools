/**
 * 取富化队列节点（业务原子，2026-10-21 P3 收录链深拆）：
 * 复用 MetaEnrichService.listEnrichQueue（有树且未匹配的平台条目）。
 */
import type { NodeExecutor } from '../types'
import { metaEnrichService } from '@/service/Share/MetaEnrichService'

export const metaEnrichListNode: NodeExecutor = {
  type: 'metaEnrichList',
  name: '取富化队列',
  icon: 'AppstoreOutlined',
  group: 'business',
  outputHint: '{ items, count }（items 每项含 id/title/fileTree——单条富化的输入）',
  configSchema: [
    { key: 'limit', label: '最多多少条', type: 'number', defaultValue: 10, help: '上限 1000；富化含外部 API 调用，建议小批量' }
  ],
  async run(ctx) {
    const items = await metaEnrichService.listEnrichQueue(Number(ctx.config.limit || 10))
    return { items: items as unknown as Record<string, any>[], count: items.length }
  }
}
