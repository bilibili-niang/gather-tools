/**
 * 健康快照节点（B 类整节点，2026-10-20 P3）：复用 ShareHealthJob.execute。
 */
import type { NodeExecutor } from '../types'
import { ShareHealthJob } from '@/cron/jobs/shareHealth.job'

export const shareHealthNode: NodeExecutor = {
  type: 'shareHealth',
  name: '健康快照',
  icon: 'DashboardOutlined',
  group: 'business',
  outputHint: '快照结果（statDate + 采集指标）',
  configSchema: [
    { key: 'snapshot', label: '保存每日快照', type: 'boolean', defaultValue: true, help: '关闭后只采集本次指标返回，不写入每日快照表（临时看数用）' }
  ],
  async run(ctx) {
    const job = new ShareHealthJob()
    const result = await job.execute(
      { snapshot: ctx.config.snapshot === undefined ? true : !!ctx.config.snapshot },
      { logId: 'workflow-node', jobId: `workflow:${ctx.runId ?? 0}`, triggerType: 'manual' }
    )
    return { success: result.success, message: result.message, data: (result.data as Record<string, any>) ?? null }
  }
}
