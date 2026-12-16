/**
 * 更新资源节点（业务）：白名单字段更新（当前仅 overview），复用 shareItemService.updateOverview（2026-10-19 新增）。
 * 不提供通用字段写入——新字段需求走「新增具名方法 + configSchema 增选项」流程，防止工作流改坏业务数据。
 */
import type { NodeExecutor } from '../types'
import { requireConfig } from '../types'
import { shareItemService } from '@/service/Share/ItemService'
import { interpolateText } from '../utils/template'

export const shareUpdateNode: NodeExecutor = {
  type: 'shareUpdate',
  name: '更新资源',
  icon: 'Edit',
  group: 'business',
  outputHint: '{ itemId, field }',
  configSchema: [
    { key: 'itemId', label: '条目 id', type: 'text', required: true, placeholder: '{{item.id}}（循环体内）' },
    { key: 'overview', label: '新简介', type: 'textarea', required: true, placeholder: '{{llm1.text}}' }
  ],
  async run(ctx) {
    requireConfig(ctx, ['itemId', 'overview'])
    const itemId = interpolateText(String(ctx.config.itemId), ctx.vars)
    const overview = interpolateText(String(ctx.config.overview), ctx.vars)
    return { ...(await shareItemService.updateOverview(itemId, overview)), field: 'overview' }
  }
}
