/**
 * 查资源节点（业务）：条目白名单查询，复用 shareItemService.listForWorkflow（2026-10-19 新增）。
 * share 表资源行查询（shareByIds 模式）走 ShareRepository.findWhereIn 现成方法。
 */
import type { NodeExecutor } from '../types'
import { NodeRunError, requireConfig } from '../types'
import { shareItemService } from '@/service/Share/ItemService'
import { interpolateValue } from '../utils/template'

const resolveRef = (raw: unknown, vars: Record<string, any>): any =>
  typeof raw === 'string' ? interpolateValue(raw, { scope: vars }) : raw

export const shareQueryNode: NodeExecutor = {
  type: 'shareQuery',
  name: '查资源',
  icon: 'Search',
  group: 'business',
  outputHint: '{ items }（条目/资源行数组）',
  configSchema: [
    {
      key: 'mode',
      label: '查询模式',
      type: 'select',
      required: true,
      options: [
        { label: '简介为空的条目（待生成）', value: 'overviewEmpty' },
        { label: '近 N 天高分条目', value: 'recentTopRated' },
        { label: '按条目 id', value: 'itemIds' }
      ]
    },
    { key: 'ids', label: '条目 id 列表', type: 'textarea', placeholder: '逗号分隔，支持 {{引用}}', showIf: undefined },
    { key: 'days', label: '近多少天', type: 'number', defaultValue: 7, showIf: undefined },
    { key: 'limit', label: '最多多少条', type: 'number', defaultValue: 20, help: '上限 100（防大查询拖库）' }
  ],
  async run(ctx) {
    requireConfig(ctx, ['mode'])
    const mode = String(ctx.config.mode)
    const limit = Number(ctx.config.limit || 20)
    if (mode === 'itemIds') {
      const rawIds = resolveRef(ctx.config.ids, ctx.vars)
      const ids = String(rawIds || '')
        .split(',')
        .map(s => s.trim())
        .filter(Boolean)
      const items = await shareItemService.listForWorkflow({ mode, limit, ids })
      return { items }
    }
    if (mode === 'overviewEmpty' || mode === 'recentTopRated') {
      const items = await shareItemService.listForWorkflow({ mode, limit, days: Number(ctx.config.days || 7) })
      return { items }
    }
    throw new NodeRunError(`未知查询模式：${mode}`)
  }
}
