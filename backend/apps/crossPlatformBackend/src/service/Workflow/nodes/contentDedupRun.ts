/**
 * 执行去重节点（业务方法节点，2026-10-22 拆分自 contentDedup 整节点）：
 * 单一逻辑 = contentDedupService.run()（冗余组内保一弃余，原因写 linkCheckReason）。
 * 输出 { groups, offline }。
 */
import type { NodeExecutor } from '../types'
import { contentDedupService } from '@/service/Share/ContentDedupService'

export const contentDedupRunNode: NodeExecutor = {
  type: 'contentDedupRun',
  name: '执行内容去重',
  icon: 'CopyOutlined',
  group: 'business',
  outputHint: '{ groups, offline }（offline=本次下架数）',
  configSchema: [],
  async run(ctx) {
    void ctx
    const summary = await contentDedupService.run()
    return { groups: summary.groups, offline: summary.offline }
  }
}
