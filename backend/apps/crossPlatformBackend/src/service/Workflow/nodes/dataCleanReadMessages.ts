/**
 * 清理已读消息节点（业务方法节点，2026-10-22 拆分自 dataClean 整节点）：
 * 单一逻辑 = 已读用户消息按保留天数硬删（未读不清理）。输出 { deleted }。
 */
import type { NodeExecutor } from '../types'
import { cleanReadMessages } from '@/service/DataCleanService'

export const dataCleanReadMessagesNode: NodeExecutor = {
  type: 'dataCleanReadMessages',
  name: '清理已读消息',
  icon: 'MailOutlined',
  group: 'business',
  outputHint: '{ deleted }（删除行数）',
  configSchema: [{ key: 'retentionDays', label: '保留天数', type: 'number', defaultValue: 30 }],
  async run(ctx) {
    const retentionDays = Math.max(1, Number(ctx.config.retentionDays) || 30)
    const deleted = await cleanReadMessages(retentionDays)
    return { deleted }
  }
}
