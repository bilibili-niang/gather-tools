/**
 * 单条匹配节点（业务原子，2026-10-21 P3 收录链）：
 * 复用 ItemAutoMatchService.matchAndAdopt——多源搜索判定 → 命中收录 / 未命中标 notFound。
 * 设计为 forEach 循环体内单条粒度（搜索含外部 API，配 intervalMs）。
 */
import type { NodeExecutor } from '../types'
import { requireConfig } from '../types'
import { itemAutoMatchService } from '@/service/Share/ItemAutoMatchService'
import { interpolateValue, resolvePath } from '../utils/template'

export const itemAutoMatchOneNode: NodeExecutor = {
  type: 'itemAutoMatchOne',
  name: '单条匹配',
  icon: 'AimOutlined',
  group: 'business',
  outputHint: '{ hit, source?, externalId?, metaTitle? }（hit=false 已标 notFound）',
  configSchema: [
    { key: 'row', label: '清单项引用', type: 'text', required: true, placeholder: '{{item}}（循环体当前项）' }
  ],
  async run(ctx) {
    requireConfig(ctx, ['row'])
    const raw = typeof ctx.config.row === 'string' ? interpolateValue(ctx.config.row, { scope: ctx.vars }) : ctx.config.row
    const row = resolvePath({ v: raw }, 'v')
    if (!row || typeof row !== 'object' || !(row as any).id) {
      throw new Error('清单项无效：缺少 id 字段（检查 row 引用是否指向待匹配清单项）')
    }
    const r = await itemAutoMatchService.matchAndAdopt({
      id: String((row as any).id),
      title: String((row as any).title ?? ''),
      kind: String((row as any).kind ?? 'movie'),
      seasonNumber: Number((row as any).seasonNumber ?? 0)
    })
    return { ...r }
  }
}
