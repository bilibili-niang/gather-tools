/**
 * 研判邮件渲染节点（2026-11-11 需求 §2.4/§2.5）
 *
 * 研判邮件的排版从「LLM 直接生成 HTML」收归代码模板：LLM 只产结构化字段
 * （action/conviction/amountSuggestion/watchedFocus/reasons/riskNotes），
 * 本节点拼昨日命中回顾（C2）后调 renderWatchMail 输出 { html, subject }。
 *
 * 工作流接线：llm(json) → marketMailRender → mailSend(contentMode=htmlVar, html={{renderX.html}})。
 * 昨日无可回填研判行时「昨天说对了没」板块整体省略（内容特性，非兜底）。
 */
import type { NodeExecutor } from '../types'
import { NodeRunError, requireConfig } from '../types'
import { resolvePath } from '../utils/template'
import MarketService from '@/service/Market/MarketService'
import { renderWatchMail } from '@/service/Market/mailTemplates'
import { todayBeijing, getBeijingHour } from '../utils/beijingDate'

export const marketMailRenderNode: NodeExecutor = {
  type: 'marketMailRender',
  name: '研判邮件渲染',
  icon: 'MailPlus',
  group: 'business',
  outputHint: '{ html, subject, recapCount }',
  configSchema: [
    { key: 'llmRef', label: '研判 JSON 引用', type: 'text', defaultValue: 'llm.json', placeholder: '如 llm.json（llm 节点 JSON 输出）' },
    { key: 'directionKey', label: '方向 key', type: 'text', required: true, placeholder: 'tech / bond_dividend_lowvol' },
    {
      key: 'slot',
      label: '时段',
      type: 'select',
      defaultValue: 'auto',
      options: [
        { label: '自动（按当前北京时间，<15 点为早盘）', value: 'auto' },
        { label: '早盘', value: 'am' },
        { label: '晚间', value: 'pm' }
      ]
    }
  ],
  async run(ctx) {
    requireConfig(ctx, ['directionKey'])
    const ref = String(ctx.config.llmRef || 'llm.json')
    const json = resolvePath(ctx.vars, ref) as Record<string, any>
    if (!json || typeof json !== 'object') throw new NodeRunError(`研判 JSON 引用未取到对象：${ref}`)
    if (!json.action) throw new NodeRunError('研判 JSON 缺 action 字段（LLM 输出契约不完整）')

    const directionKey = String(ctx.config.directionKey)
    // auto：#40/#41 同一工作流 09:00/21:00 双时段触发，按北京时间 <15 点判早盘
    const bjHour = getBeijingHour()
    const slot = (String(ctx.config.slot || 'auto') === 'auto' ? (bjHour < 15 ? 'am' : 'pm') : String(ctx.config.slot) === 'pm' ? 'pm' : 'am') as 'am' | 'pm'
    const sub = await new MarketService().getSubscription()
    const dir = sub.directions.find(d => d.key === directionKey)
    if (!dir) throw new NodeRunError(`订阅配置缺少方向：${directionKey}`)
    const directionLabel = dir.label || directionKey

    // C2 昨日命中回顾（空数组 = 板块省略）
    const recap = await new MarketService().yesterdayOutlookRecap()

    const tradeDate = todayBeijing()
    const { html, subject } = renderWatchMail({
      directionLabel,
      tradeDate,
      slot,
      watch: {
        action: String(json.action),
        conviction: String(json.conviction ?? 'low'),
        amountSuggestion: json.amountSuggestion === null || json.amountSuggestion === undefined ? null : Number(json.amountSuggestion),
        reasons: json.reasons ? String(json.reasons) : null,
        riskNotes: json.riskNotes ? String(json.riskNotes) : null,
        watchedFocus: Array.isArray(json.watchedFocus) ? json.watchedFocus : null
      },
      recap: recap as any
    })
    return { html, subject, recapCount: recap.length }
  }
}
