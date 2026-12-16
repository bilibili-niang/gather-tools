/**
 * 发送邮件节点（业务）：三种内容模式——text / htmlVar（上游 LLM 生成的 HTML）/ template（模板库引用）。
 * 通道复用 mailer.ts（cron_config mail_report_config 单一数据源）。
 * 模板变量与注入数据不匹配 → 节点 error（列出缺失变量，不补默认——禁止兜底铁律）。
 */
import type { NodeExecutor } from '../types'
import { NodeRunError, requireConfig } from '../types'
import { sendMail } from '@/service/Report/mailer'
import WorkflowEmailTemplate from '@/schema/workflow/WorkflowEmailTemplate'
import { interpolateText, interpolateValue, resolvePath } from '../utils/template'

const MAIL_IMAGE_HOST_ALLOWLIST = ['fight4beauty.com', 'lain.fight4beauty.com']

const assertImageHosts = (html: string): void => {
  const hosts = [...html.matchAll(/<img[^>]+src=["']https?:\/\/([^/"']+)/gi)].map(m => m[1].toLowerCase())
  const bad = hosts.filter(h => !MAIL_IMAGE_HOST_ALLOWLIST.some(allow => h === allow || h.endsWith(`.${allow}`)))
  if (bad.length) {
    throw new NodeRunError(`邮件图片域名不在白名单（${[...new Set(bad)].join('、')}）——反垃圾约束，仅允许自有 CDN`)
  }
}

export const mailSendNode: NodeExecutor = {
  type: 'mailSend',
  name: '发送邮件',
  icon: 'Mail',
  group: 'business',
  outputHint: '{ to, subject }',
  configSchema: [
    { key: 'to', label: '收件人', type: 'text', placeholder: '逗号分隔；缺省用 cron_config 默认收件人' },
    { key: 'subject', label: '主题', type: 'text', required: true, placeholder: '支持 {{引用}}' },
    {
      key: 'contentMode',
      label: '内容模式',
      type: 'select',
      defaultValue: 'text',
      options: [
        { label: '纯文本', value: 'text' },
        { label: '上游 HTML 变量（LLM 生成）', value: 'htmlVar' },
        { label: '模板库引用', value: 'template' }
      ]
    },
    { key: 'text', label: '文本内容', type: 'textarea', showIf: undefined },
    { key: 'html', label: 'HTML 内容引用', type: 'text', placeholder: '{{llm1.text}}', showIf: undefined },
    { key: 'templateId', label: '模板 id', type: 'text', placeholder: '模板库 id 或 {{引用}}', showIf: undefined },
    {
      key: 'varsMapping',
      label: '模板变量注入',
      type: 'textarea',
      placeholder: '每行一条：变量名={{引用}}\n如：title={{item.title}}',
      help: 'template 模式用；缺失变量会报错列出'
    }
  ],
  async run(ctx) {
    requireConfig(ctx, ['subject', 'contentMode'])
    const subject = interpolateText(String(ctx.config.subject), ctx.vars)
    const to = ctx.config.to ? interpolateText(String(ctx.config.to), ctx.vars) : undefined
    const mode = String(ctx.config.contentMode)
    if (mode === 'text') {
      requireConfig(ctx, ['text'])
      const { to: sent } = await sendMail({ to, subject, text: interpolateText(String(ctx.config.text), ctx.vars) })
      return { to: sent, subject }
    }
    if (mode === 'htmlVar') {
      requireConfig(ctx, ['html'])
      const html = interpolateValue(String(ctx.config.html), { scope: ctx.vars })
      if (typeof html !== 'string' || !html.trim()) throw new NodeRunError('HTML 内容引用未取到字符串')
      assertImageHosts(html)
      const { to: sent } = await sendMail({ to, subject, html })
      return { to: sent, subject }
    }
    // template 模式：读模板 → 解析注入变量 → 校验齐全 → 插值发送
    requireConfig(ctx, ['templateId'])
    const templateId = interpolateText(String(ctx.config.templateId), ctx.vars)
    const tpl = await WorkflowEmailTemplate.findByPk(Number(templateId))
    if (!tpl) throw new NodeRunError(`邮件模板不存在：${templateId}`)
    const mapping: Record<string, any> = {}
    const missing: string[] = []
    const declaredVars = (tpl.get('variables') || []) as Array<{ name: string }>
    for (const line of String(ctx.config.varsMapping || '').split('\n').map(s => s.trim()).filter(Boolean)) {
      const m = line.match(/^([\w-]+)\s*=\s*(.+)$/)
      if (!m) throw new NodeRunError(`变量注入格式错误：${line}（应为 变量名={{引用}}）`)
      mapping[m[1]] = resolvePath(ctx.vars, m[2].replace(/^\{\{|\}\}$/g, '').trim())
    }
    for (const v of declaredVars) {
      if (mapping[v.name] === undefined || mapping[v.name] === null) missing.push(v.name)
    }
    if (missing.length) throw new NodeRunError(`模板变量缺失注入：${missing.join('、')}`)
    const { to: sent } = await sendMail({
      to,
      subject: interpolateText(tpl.get('subjectTpl') as string, mapping),
      html: interpolateText(tpl.get('bodyTpl') as string, mapping)
    })
    return { to: sent, subject: interpolateText(tpl.get('subjectTpl') as string, mapping) }
  }
}
