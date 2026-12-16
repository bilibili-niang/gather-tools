/**
 * 发送站内信节点（业务）：复用 messageService.notifyTaskEvent（落库 + WS 实时推）。
 * 与 mailSend（邮件）互补：站内信即时轻量，邮件正式可达。
 */
import type { NodeExecutor } from '../types'
import { NodeRunError, requireConfig } from '../types'
import { messageService } from '@/service/Message/MessageService'
import { interpolateText } from '../utils/template'

const LEVELS = ['info', 'success', 'warning', 'error'] as const

export const notifyNode: NodeExecutor = {
  type: 'notify',
  name: '发送站内信',
  icon: 'Bell',
  group: 'business',
  outputHint: '{ messageId }（落库失败返回 null——消息是旁路，不阻断工作流）',
  configSchema: [
    { key: 'toUserId', label: '收件人 userId', type: 'text', required: true, placeholder: 'uuid 或 {{引用}}' },
    { key: 'title', label: '标题', type: 'text', required: true, placeholder: '支持 {{引用}}' },
    { key: 'content', label: '正文', type: 'textarea', placeholder: '支持 {{引用}}' },
    {
      key: 'level',
      label: '级别',
      type: 'select',
      defaultValue: 'info',
      options: LEVELS.map(l => ({ label: l, value: l }))
    }
  ],
  async run(ctx) {
    requireConfig(ctx, ['toUserId', 'title'])
    const toUserId = interpolateText(String(ctx.config.toUserId), ctx.vars)
    const level = String(ctx.config.level || 'info')
    if (!LEVELS.includes(level as (typeof LEVELS)[number])) throw new NodeRunError(`未知消息级别：${level}`)
    const messageId = await messageService.notifyTaskEvent({
      userId: toUserId,
      type: 'workflow',
      // 关联 run：消息盒子「展开明细」按此拉取运行步骤结果（MessageBell wf-run: 分支）
      jobId: ctx.runId ? `wf-run:${ctx.runId}` : null,
      level: level as 'info' | 'success' | 'warning' | 'error',
      title: interpolateText(String(ctx.config.title), ctx.vars),
      content: ctx.config.content ? interpolateText(String(ctx.config.content), ctx.vars) : null
    })
    return { messageId }
  }
}
