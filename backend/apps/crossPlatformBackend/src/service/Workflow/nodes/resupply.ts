/**
 * 失效补货节点（业务）：复用 ShareResupplyService.resupplyBatch（同步执行，批小防长阻塞）。
 */
import type { NodeExecutor } from '../types'
import { shareResupplyService } from '@/service/Share/ShareResupplyService'

export const resupplyNode: NodeExecutor = {
  type: 'resupply',
  name: '失效补货',
  icon: 'CloudUpload',
  group: 'business',
  outputHint: '{ report }（补货批报告：candidates/成功/失败明细）',
  configSchema: [
    { key: 'batchLimit', label: '本批补多少条', type: 'number', defaultValue: 3, help: '默认 3，上限 5（同步执行防长阻塞）' }
  ],
  async run(ctx) {
    const batchLimit = Math.min(Math.max(1, Number(ctx.config.batchLimit || 3)), 5)
    const report = await shareResupplyService.resupplyBatch(batchLimit)
    return { report: report as unknown as Record<string, any> }
  }
}
