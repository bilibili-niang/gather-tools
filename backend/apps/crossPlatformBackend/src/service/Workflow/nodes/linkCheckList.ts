/**
 * 取待检清单节点（业务原子，2026-10-20 P2 链接巡检样板）：
 * 复用 ShareLinkCheckService.listTargets（ids 优先 / pending / all 三种口径），输出数组供 forEach 消费。
 */
import type { NodeExecutor } from '../types'
import { shareLinkCheckService } from '@/service/Share/ShareLinkCheckService'
import { interpolateValue } from '../utils/template'

export const linkCheckListNode: NodeExecutor = {
  type: 'linkCheckList',
  name: '取待检清单',
  icon: 'UnorderedList',
  group: 'business',
  outputHint: '{ items, count }（items 每项含 id/title/platform/url/extractCode）',
  configSchema: [
    { key: 'ids', label: '资源 id 列表（优先于 scope）', type: 'textarea', placeholder: '逗号分隔，支持 {{引用}}' },
    {
      key: 'scope',
      label: '清单口径',
      type: 'select',
      defaultValue: 'pending',
      options: [
        { label: '未检测 + 检测异常', value: 'pending' },
        { label: '全部未软删资源', value: 'all' }
      ]
    },
    { key: 'limit', label: '最多多少条', type: 'number', defaultValue: 20, help: '硬上限 50' }
  ],
  async run(ctx) {
    const raw = ctx.config.ids
      ? (typeof ctx.config.ids === 'string' ? interpolateValue(ctx.config.ids, { scope: ctx.vars }) : ctx.config.ids)
      : ''
    const ids = String(Array.isArray(raw) ? raw.join(',') : raw || '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
    const scope = ctx.config.scope === 'all' ? 'all' : 'pending'
    const items = await shareLinkCheckService.listTargets(
      { ids: ids.length ? ids : undefined, scope },
      Math.min(Number(ctx.config.limit || 20), 50)
    )
    return { items, count: items.length, scope }
  }
}
