/**
 * 告警检查节点（B 类整节点，2026-10-20 P3）：复用 AlertCheckJob.execute（checkAndNotify）。
 */
import type { NodeExecutor } from '../types'
import { AlertCheckJob } from '@/cron/jobs/alertCheck.job'

export const alertCheckNode: NodeExecutor = {
  type: 'alertCheck',
  name: '告警检查',
  icon: 'AlertOutlined',
  group: 'business',
  outputHint: '检查结果（触发的告警与通知去向）',
  configSchema: [],
  async run(ctx) {
    const job = new AlertCheckJob()
    const result = await job.execute(
      {} as Record<string, never>,
      { logId: 'workflow-node', jobId: `workflow:${ctx.runId ?? 0}`, triggerType: 'manual' }
    )
    return { success: result.success, message: result.message, data: (result.data as Record<string, any>) ?? null }
  }
}
