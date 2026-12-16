/**
 * 清理非法请求日志节点（业务方法节点，2026-12-04 日志表治理 P2）：
 * 单一逻辑 = illegal_request 按保留天数硬删（404 未命中白名单路径的采集记录）。
 * 输出 { deleted }。
 */
import type { NodeExecutor } from '../types'
import { cleanIllegalRequests } from '@/service/DataCleanService'

export const dataCleanIllegalRequestsNode: NodeExecutor = {
  type: 'dataCleanIllegalRequests',
  name: '清理非法请求日志',
  icon: 'DeleteOutlined',
  group: 'business',
  outputHint: '{ deleted }（删除行数）',
  configSchema: [{ key: 'retentionDays', label: '保留天数', type: 'number', defaultValue: 180 }],
  async run(ctx) {
    const retentionDays = Math.max(1, Number(ctx.config.retentionDays) || 180)
    const deleted = await cleanIllegalRequests(retentionDays)
    return { deleted }
  }
}
