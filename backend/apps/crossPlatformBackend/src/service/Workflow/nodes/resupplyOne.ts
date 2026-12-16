/**
 * 单条补货节点（业务原子，2026-10-20 P3）：复用 ShareResupplyService.resupplyOne
 * （搜索换源 → persistResource 入库/去重/验活 → 冷却标记，全在方法内）。
 * 设计为 forEach 循环体内单条粒度。
 */
import type { NodeExecutor } from '../types'
import { requireConfig } from '../types'
import { shareResupplyService } from '@/service/Share/ShareResupplyService'
import { interpolateValue, resolvePath } from '../utils/template'

export const resupplyOneNode: NodeExecutor = {
  type: 'resupplyOne',
  name: '单条补货',
  icon: 'CloudUploadOutlined',
  group: 'business',
  outputHint: '{ result }（ok/newShareId/detail——失败已自动记冷却，不阻断循环）',
  configSchema: [
    { key: 'candidate', label: '候选引用', type: 'text', required: true, placeholder: '{{item}}（循环体当前项）' }
  ],
  async run(ctx) {
    requireConfig(ctx, ['candidate'])
    const raw = typeof ctx.config.candidate === 'string' ? interpolateValue(ctx.config.candidate, { scope: ctx.vars }) : ctx.config.candidate
    const candidate = resolvePath({ v: raw }, 'v')
    if (!candidate || typeof candidate !== 'object' || !(candidate as any).id) {
      throw new Error('候选无效：缺少 id 字段（检查 candidate 引用是否指向找补货候选的清单项）')
    }
    const result = await shareResupplyService.resupplyOne(candidate as never)
    return { result: result as unknown as Record<string, any> }
  }
}
