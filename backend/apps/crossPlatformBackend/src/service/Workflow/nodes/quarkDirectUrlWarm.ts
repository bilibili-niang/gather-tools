/**
 * 夸克直链预热节点（B 类整节点，2026-10-21 P3 分级归整）：
 * 复用 QuarkDirectUrlWarmJob.execute（单块预热逻辑，拆细无独立复用场景）。
 */
import type { NodeExecutor } from '../types'
import { QuarkDirectUrlWarmJob } from '@/cron/jobs/quarkDirectUrlWarm.job'

export const quarkDirectUrlWarmNode: NodeExecutor = {
  type: 'quarkDirectUrlWarm',
  name: '直链预热',
  icon: 'ThunderboltOutlined',
  group: 'business',
  outputHint: '预热报告（活跃 fid 直链刷新计数）',
  configSchema: [
    { key: 'limit', label: '单次预热条数', type: 'number', defaultValue: 10, help: '每条一次夸克 download 直链请求' }
  ],
  async run(ctx) {
    const job = new QuarkDirectUrlWarmJob()
    const result = await job.execute(
      { limit: Number(ctx.config.limit || 10) },
      { logId: 'workflow-node', jobId: `workflow:${ctx.runId ?? 0}`, triggerType: 'manual' }
    )
    return { success: result.success, message: result.message, data: (result.data as Record<string, any>) ?? null }
  }
}
