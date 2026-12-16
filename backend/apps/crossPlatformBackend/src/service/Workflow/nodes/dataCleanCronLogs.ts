/**
 * 清理执行日志节点（业务方法节点，2026-10-22 拆分自 dataClean 整节点）：
 * 单一逻辑 = cron_log 按保留天数硬删。输出 { deleted }。
 */
import type { NodeExecutor } from '../types'
import { cleanCronLogs } from '@/service/DataCleanService'

export const dataCleanCronLogsNode: NodeExecutor = {
  type: 'dataCleanCronLogs',
  name: '清理执行日志',
  icon: 'DeleteOutlined',
  group: 'business',
  outputHint: '{ deleted }（删除行数）',
  configSchema: [{ key: 'retentionDays', label: '保留天数', type: 'number', defaultValue: 90 }],
  async run(ctx) {
    const retentionDays = Math.max(1, Number(ctx.config.retentionDays) || 90)
    const deleted = await cleanCronLogs(retentionDays)
    return { deleted }
  }
}
