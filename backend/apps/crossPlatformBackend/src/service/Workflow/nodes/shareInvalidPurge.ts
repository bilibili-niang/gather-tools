/**
 * 失效自动软删节点（业务方法节点，2026-10-22 拆分自 shareMaintain 整节点）：
 * 单一逻辑 = 失效（linkStatus=2）持续超阈值的资源入回收站（可恢复）；
 * 单批上限与阈值常量口径与 ShareMaintainJob 一致。输出 { count, days }。
 */
import type { NodeExecutor } from '../types'
import { invalidPurge } from '@/service/Share/ShareMaintainService'

export const shareInvalidPurgeNode: NodeExecutor = {
  type: 'shareInvalidPurge',
  name: '失效自动软删',
  icon: 'DeleteRowOutlined',
  group: 'business',
  outputHint: '{ count, days }',
  configSchema: [{ key: 'days', label: '失效持续天数阈值', type: 'number', defaultValue: 14 }],
  async run(ctx) {
    const days = Math.min(180, Math.max(3, Math.floor(Number(ctx.config.days) || 14)))
    const count = await invalidPurge(days)
    return { count, days }
  }
}
