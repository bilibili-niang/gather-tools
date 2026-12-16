/**
 * 取刷新清单节点（业务原子，2026-10-21 P3 收录链深拆）：
 * 复用 ShareFileTreeService.listRefreshTargets（ids 优先 / stale / noTree / noFid 四口径）。
 */
import type { NodeExecutor } from '../types'
import { shareFileTreeService } from '@/service/Share/ShareFileTreeService'
import { interpolateValue } from '../utils/template'

export const treeRefreshListNode: NodeExecutor = {
  type: 'treeRefreshList',
  name: '取刷新清单',
  icon: 'FolderOpenOutlined',
  group: 'business',
  outputHint: '{ items, count }（items 每项含 id/title/platform/url/extractCode）',
  configSchema: [
    { key: 'ids', label: '资源 id 列表（优先于 scope）', type: 'textarea', placeholder: '逗号分隔，支持 {{引用}}' },
    {
      key: 'scope',
      label: '清单口径',
      type: 'select',
      defaultValue: 'noTree',
      options: [
        { label: '从未建树的活链（首建）', value: 'noTree' },
        { label: '旧树重刷（探测时间过期）', value: 'stale' },
        { label: '有树但缺 fid（夸克播放配套）', value: 'noFid' }
      ]
    }
  ],
  async run(ctx) {
    const raw = ctx.config.ids
      ? (typeof ctx.config.ids === 'string' ? interpolateValue(ctx.config.ids, { scope: ctx.vars }) : ctx.config.ids)
      : ''
    const ids = String(Array.isArray(raw) ? raw.join(',') : raw || '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
    const items = await shareFileTreeService.listRefreshTargets({
      ids: ids.length ? ids : undefined,
      scope: (ctx.config.scope as 'stale' | 'noTree' | 'noFid') || 'noTree'
    })
    return { items: items as unknown as Record<string, any>[], count: items.length }
  }
}
