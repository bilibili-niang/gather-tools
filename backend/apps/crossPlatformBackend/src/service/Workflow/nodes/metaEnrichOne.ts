/**
 * 单条富化节点（业务原子，2026-10-21 P3 收录链深拆）：
 * 复用 MetaEnrichService.enrichTarget——classifyTree → 树×TMDB 别名池 → 标题搜索 → 类型路由源链。
 * 设计为 forEach 循环体内单条粒度（富化含外部 API 调用，务必配 intervalMs）。
 */
import type { NodeExecutor } from '../types'
import { requireConfig } from '../types'
import { metaEnrichService } from '@/service/Share/MetaEnrichService'
import { interpolateValue, resolvePath } from '../utils/template'

export const metaEnrichOneNode: NodeExecutor = {
  type: 'metaEnrichOne',
  name: '单条富化',
  icon: 'DeploymentUnitOutlined',
  group: 'business',
  outputHint: '{ outcome, source, metaTitle, reason }（outcome: matched/not_found/failed）',
  configSchema: [
    { key: 'row', label: '队列项引用', type: 'text', required: true, placeholder: '{{item}}（循环体当前项）' }
  ],
  async run(ctx) {
    requireConfig(ctx, ['row'])
    const raw = typeof ctx.config.row === 'string' ? interpolateValue(ctx.config.row, { scope: ctx.vars }) : ctx.config.row
    const row = resolvePath({ v: raw }, 'v')
    if (!row || typeof row !== 'object' || !(row as any).id) {
      throw new Error('队列项无效：缺少 id 字段（检查 row 引用是否指向富化队列项）')
    }
    const result = await metaEnrichService.enrichTarget({
      id: String((row as any).id),
      title: String((row as any).title ?? ''),
      fileTree: (row as any).fileTree ?? null
    })
    return { ...result }
  }
}
