/**
 * 冗余扫描节点（业务方法节点，2026-10-22 拆分自 contentDedup 整节点）：
 * 单一逻辑 = findRedundantGroups() 只读扫描。输出 { groups, groupCount, removable }。
 */
import type { NodeExecutor } from '../types'
import { contentDedupService } from '@/service/Share/ContentDedupService'

export const contentDedupScanNode: NodeExecutor = {
  type: 'contentDedupScan',
  name: '冗余扫描',
  icon: 'SearchOutlined',
  group: 'business',
  outputHint: '{ groups, groupCount, removable }（removable=可下架条数）',
  configSchema: [],
  async run(ctx) {
    void ctx
    const groups = await contentDedupService.findRedundantGroups()
    const removable = groups.reduce((s, g) => s + g.orderedIds.length - 1, 0)
    return { groups: groups as unknown as Record<string, any>[], groupCount: groups.length, removable }
  }
}
