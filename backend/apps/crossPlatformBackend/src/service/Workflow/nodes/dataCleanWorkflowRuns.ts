/**
 * 清理工作流运行记录节点（业务方法节点，2026-12-04 日志表治理 P0）：
 * 单一逻辑 = workflow_run + workflow_run_step 按保留天数成对硬删（跳过 running）。
 * 输出 { runsDeleted, stepsDeleted }。
 */
import type { NodeExecutor } from '../types'
import { cleanWorkflowRuns } from '@/service/DataCleanService'

export const dataCleanWorkflowRunsNode: NodeExecutor = {
  type: 'dataCleanWorkflowRuns',
  name: '清理工作流运行记录',
  icon: 'DeleteOutlined',
  group: 'business',
  outputHint: '{ runsDeleted, stepsDeleted }（删除的运行/步骤行数）',
  configSchema: [{ key: 'retentionDays', label: '保留天数', type: 'number', defaultValue: 14 }],
  async run(ctx) {
    const retentionDays = Math.max(1, Number(ctx.config.retentionDays) || 14)
    return cleanWorkflowRuns(retentionDays)
  }
}
