/**
 * 追剧关注节点（B 类整节点，2026-10-20 P3）：复用 TvFollowJob.execute（followBatch）。
 */
import type { NodeExecutor } from '../types'
import { TvFollowJob } from '@/cron/jobs/tvFollow.job'

export const tvFollowNode: NodeExecutor = {
  type: 'tvFollow',
  name: '追剧关注',
  icon: 'TvOutlined',
  group: 'business',
  outputHint: '追更报告（检查数/发现新集数/收录数）',
  configSchema: [
    { key: 'batchLimit', label: '单轮检查剧集数', type: 'number', defaultValue: 10 }
  ],
  async run(ctx) {
    const job = new TvFollowJob()
    const result = await job.execute(
      { batchLimit: Number(ctx.config.batchLimit || 10) },
      { logId: 'workflow-node', jobId: `workflow:${ctx.runId ?? 0}`, triggerType: 'manual' }
    )
    return { success: result.success, message: result.message, data: (result.data as Record<string, any>) ?? null }
  }
}
