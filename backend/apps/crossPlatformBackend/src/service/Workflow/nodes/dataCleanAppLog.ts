/**
 * 清理应用日志节点（业务方法节点，2026-10-22 拆分自 dataClean 整节点）：
 * 单一逻辑 = app_log 超上限分批删最旧至目标大小 + OPTIMIZE 物理压缩。
 * 未超上限时不动作（deleted=0）。输出 { deleted, beforeMB, afterMB }。
 *
 * 2026-12-04 P1 口径统一：默认阈值 100/50 → 40/15（对齐 cron 遗留配置 40/15，
 * 两套口径二选一——表内实测 83MB 已超 40，下次执行即触发压缩）。
 */
import type { NodeExecutor } from '../types'
import { cleanAppLog } from '@/service/DataCleanService'

export const dataCleanAppLogNode: NodeExecutor = {
  type: 'dataCleanAppLog',
  name: '清理应用日志',
  icon: 'ClearOutlined',
  group: 'business',
  outputHint: '{ deleted, beforeMB, afterMB }',
  configSchema: [
    { key: 'maxSizeMB', label: '触发清理的表大小上限（MB）', type: 'number', defaultValue: 40 },
    { key: 'targetSizeMB', label: '清理目标大小（MB）', type: 'number', defaultValue: 15 }
  ],
  async run(ctx) {
    const maxSizeMB = Math.max(10, Number(ctx.config.maxSizeMB) || 40)
    const targetSizeMB = Math.max(1, Number(ctx.config.targetSizeMB) || 15)
    return cleanAppLog(maxSizeMB, targetSizeMB)
  }
}
