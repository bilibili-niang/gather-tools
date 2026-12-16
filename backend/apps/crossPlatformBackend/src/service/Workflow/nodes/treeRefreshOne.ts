/**
 * 单条刷新节点（业务原子，2026-10-21 P3 收录链深拆）：
 * 复用 ShareFileTreeService.refreshOne——ed2k 合成 / 探测建树 / 健康顺写 / 无树哨兵。
 * 设计为 forEach 循环体内单条粒度（intervalMs 限速防风控）。
 */
import type { NodeExecutor } from '../types'
import { requireConfig } from '../types'
import { shareFileTreeService } from '@/service/Share/ShareFileTreeService'
import { interpolateValue, resolvePath } from '../utils/template'

export const treeRefreshOneNode: NodeExecutor = {
  type: 'treeRefreshOne',
  name: '单条刷新',
  icon: 'FolderAddOutlined',
  group: 'business',
  outputHint: '{ item, outcome }（outcome: updated/unchanged/failed）',
  configSchema: [
    { key: 'row', label: '清单项引用', type: 'text', required: true, placeholder: '{{item}}（循环体当前项）' }
  ],
  async run(ctx) {
    requireConfig(ctx, ['row'])
    const raw = typeof ctx.config.row === 'string' ? interpolateValue(ctx.config.row, { scope: ctx.vars }) : ctx.config.row
    const row = resolvePath({ v: raw }, 'v')
    if (!row || typeof row !== 'object' || !(row as any).url) {
      throw new Error('清单项无效：缺少 url 字段（检查 row 引用是否指向刷新清单项）')
    }
    const { item, outcome } = await shareFileTreeService.refreshOne({
      id: String((row as any).id),
      title: String((row as any).title ?? ''),
      platform: String((row as any).platform ?? ''),
      url: String((row as any).url),
      extractCode: (row as any).extractCode ?? null
    })
    return { item: item as unknown as Record<string, any>, outcome }
  }
}
