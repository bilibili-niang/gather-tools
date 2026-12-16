/**
 * 触发链接巡检节点（业务）：复用 ShareLinkCheckService.startJob（异步任务句柄语义，同 aiReview 节点）。
 */
import type { NodeExecutor } from '../types'
import { shareLinkCheckService } from '@/service/Share/ShareLinkCheckService'
import { interpolateValue } from '../utils/template'

export const linkCheckNode: NodeExecutor = {
  type: 'linkCheck',
  name: '触发链接巡检',
  icon: 'LinkOutlined',
  group: 'business',
  outputHint: '{ jobId, total, reused }（空 jobId=没有待检测条目；进度走消息盒子）',
  configSchema: [
    { key: 'ids', label: '资源 id 列表（优先于 scope）', type: 'textarea', placeholder: '逗号分隔，支持 {{引用}}' },
    {
      key: 'scope',
      label: '巡检范围',
      type: 'select',
      defaultValue: 'pending',
      options: [
        { label: '未检测 + 异常重试', value: 'pending' },
        { label: '全量复检', value: 'all' }
      ]
    },
    { key: 'limit', label: '单次上限', type: 'number', defaultValue: 20, help: '硬上限 50' }
  ],
  async run(ctx) {
    const raw = ctx.config.ids
      ? (typeof ctx.config.ids === 'string' ? interpolateValue(ctx.config.ids, { scope: ctx.vars }) : ctx.config.ids)
      : ''
    const ids = String(Array.isArray(raw) ? raw.join(',') : raw || '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
    const result = await shareLinkCheckService.startJob({
      ids: ids.length ? ids : undefined,
      scope: ctx.config.scope === 'all' ? 'all' : 'pending',
      limit: Math.min(Number(ctx.config.limit || 20), 50)
    })
    // 空 jobId = 没有待检测条目（服务契约），不是错误——如实透传
    return { jobId: result.jobId, total: result.total, reused: result.reused }
  }
}
