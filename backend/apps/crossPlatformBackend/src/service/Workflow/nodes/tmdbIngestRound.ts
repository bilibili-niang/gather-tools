/**
 * TMDB 片单收录轮节点（业务方法节点，2026-10-22 拆分自 tmdbIngest 整节点）：
 * 单一逻辑 = hasRunningRound 互斥 + tmdbIngestService.runRound（参数全可配）。
 * 互斥命中输出 { skipped: true }（对齐 job 跳过语义，不视为失败）。
 */
import type { NodeExecutor } from '../types'
import { tmdbIngestService } from '@/service/PanCrawl/TmdbIngestService'

export const tmdbIngestRoundNode: NodeExecutor = {
  type: 'tmdbIngestRound',
  name: 'TMDB 片单收录轮',
  icon: 'ImportOutlined',
  group: 'business',
  outputHint: '{ skipped? } 或 { ok, message, catalogSize, executedBatches, imported, duplicate, failed, elapsedMinutes }',
  configSchema: [
    { key: 'catalogType', label: '片单类型', type: 'select', defaultValue: 'tv', options: [{ label: '剧集', value: 'tv' }, { label: '电影', value: 'movie' }] },
    { key: 'personName', label: '按演员收录（选填·仅电影）', type: 'text', defaultValue: '', placeholder: '传演员名（如 梁家辉）时片单=该演员参演电影，忽略全球热度片单' },
    { key: 'targetTotal', label: '目标收录总数', type: 'number', defaultValue: 3000 },
    { key: 'batchBudget', label: '单轮批次预算', type: 'number', defaultValue: 4 },
    { key: 'batchSize', label: '每批片单数', type: 'number', defaultValue: 50 },
    { key: 'skipIfRunning', label: '上一轮未结束则跳过（互斥）', type: 'boolean', defaultValue: true }
  ],
  async run(ctx) {
    if ((ctx.config.skipIfRunning === true || ctx.config.skipIfRunning === 'true') && (await tmdbIngestService.hasRunningRound())) {
      return { skipped: true }
    }
    const result = await tmdbIngestService.runRound(
      {
        catalogType: ctx.config.catalogType === 'movie' ? 'movie' : 'tv',
        personName: String(ctx.config.personName || '').trim() || undefined,
        targetTotal: Number(ctx.config.targetTotal) || 3000,
        batchBudget: Number(ctx.config.batchBudget) || 4,
        batchSize: Number(ctx.config.batchSize) || 50
      },
      async () => {}
    )
    return { skipped: false, ...(result as unknown as Record<string, any>) }
  }
}
