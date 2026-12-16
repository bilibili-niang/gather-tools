/**
 * 单条探测并回写节点（业务原子，2026-10-20 P2 链接巡检样板）：
 * 复用 ShareLinkCheckService.probeAndWriteback——探测（带提取码）+ 状态回写 + fileTree 顺带刷新。
 * 设计为 forEach 循环体内单条粒度（配 intervalMs 限速防风控）。
 */
import type { NodeExecutor } from '../types'
import { requireConfig } from '../types'
import { shareLinkCheckService } from '@/service/Share/ShareLinkCheckService'
import { interpolateValue, resolvePath } from '../utils/template'

export const linkCheckProbeNode: NodeExecutor = {
  type: 'linkCheckProbe',
  name: '单条探测并回写',
  icon: 'LinkOutlined',
  group: 'business',
  outputHint: '{ item }（id/title/platform/linkStatus/reason/shareTitle/elapsedMs）',
  configSchema: [
    { key: 'row', label: '清单项引用', type: 'text', required: true, placeholder: '{{item}}（循环体当前项）' }
  ],
  async run(ctx) {
    requireConfig(ctx, ['row'])
    const raw = typeof ctx.config.row === 'string' ? interpolateValue(ctx.config.row, { scope: ctx.vars }) : ctx.config.row
    const row = resolvePath({ v: raw }, 'v')
    if (!row || typeof row !== 'object' || !(row as any).url) {
      throw new Error('清单项无效：缺少 url 字段（检查 row 引用是否指向清单项对象）')
    }
    const item = await shareLinkCheckService.probeAndWriteback({
      id: String((row as any).id),
      title: String((row as any).title ?? ''),
      platform: String((row as any).platform ?? ''),
      url: String((row as any).url),
      extractCode: (row as any).extractCode ?? null
    })
    return { item }
  }
}
