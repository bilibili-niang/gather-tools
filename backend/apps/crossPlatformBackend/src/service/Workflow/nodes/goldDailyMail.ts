/**
 * 黄金日报邮件节点（黄金行情监听 M3，.docs/11-12/黄金行情监听需求.md）
 *
 * 当日快照 + 当日阈值告警 → renderGoldDailyMail → sendMail（mail_report_config 通道）。
 * 无当日数据静默不发（避免空日报）。由 workflowTrigger 每日收盘后拉动（编排见需求 M3 节）。
 * M4 新闻段（黄金要闻 LLM 研判）并入此渲染。
 */
import type { NodeExecutor } from '../types'
import MarketGoldQuote from '@/schema/market/MarketGoldQuote'
import MarketGoldAlert from '@/schema/market/MarketGoldAlert'
import { sendMail } from '@/service/Report/mailer'
import { renderGoldDailyMail } from '@/service/Market/mailTemplates'
import { ChatOptions } from '@/service/Llm/llmClient'
import { chatWithCensorshipRetry } from './marketEventAnalysis'
import { GOLD_EVENT_SYSTEM } from '@/service/Workflow/utils/marketPromptContext'
import { extractJson } from '../utils/extractJson'
import GoldService from '@/service/Market/GoldService'
import CronConfigRepository from '@/repository/CronConfigRepository'
import { error } from '@/config/log4j'
import { todayBeijing, getBeijingHHmm } from '@/service/Workflow/utils/beijingDate'

export const goldDailyMailNode: NodeExecutor = {
  type: 'goldDailyMail',
  name: '黄金日报邮件',
  icon: 'Mail',
  group: 'business',
  outputHint: '{ mailed, quotes, alerts, tradeDate }',
  configSchema: [],
  async run() {
    const tradeDate = todayBeijing()
    const quotes = await MarketGoldQuote.findAll({
      where: { tradeDate } as any,
      order: [['sourceType', 'ASC'], ['sourceId', 'ASC']],
      raw: true
    })
    if (!quotes.length) {
      return { mailed: false, quotes: 0, alerts: 0, tradeDate, reason: 'no-data' }
    }

    const alerts = (await MarketGoldAlert.findAll({
      where: { tradeDate } as any,
      order: [['id', 'ASC']],
      raw: true
    })) as any[]

    const hhmm = getBeijingHHmm()

    // M4：当日黄金新闻（关键词过滤全源）+ LLM 消息研判（GOLD_EVENT_SYSTEM，高影响进日报与即时邮件）
    const goldService = new GoldService()
    const newsData = await goldService.goldNews({ tradeDate, size: 30 })
    const newsSample = (newsData.records as any[]).slice(0, 8).map(n => ({ title: n.title, source: n.source }))
    let analyses: Array<{ direction: string; impact: string; analysis: string }> = []
    if (newsData.records.length) {
      try {
        const titles = (newsData.records as any[]).map(n => `- ${n.title}`).join('\n')
        const options: ChatOptions = {
          system: GOLD_EVENT_SYSTEM,
          user: `现在时间：${tradeDate} ${hhmm}
当日黄金相关新闻（${newsData.records.length} 条）：
${titles}
按 system 规则输出研判 JSON。`
        }
        const result = await chatWithCensorshipRetry(options)
        const parsed = extractJson(result.text)
        analyses = (Array.isArray(parsed.impacts) ? parsed.impacts : [])
          .filter(i => i.impact !== 'low')
          .slice(0, 5)
          .map(i => ({ direction: String(i.direction), impact: String(i.impact), analysis: String(i.analysis ?? '') }))
      } catch (e: unknown) {
        error(`[goldDailyMail] 黄金消息研判失败（日报继续不带研判段）：${e instanceof Error ? e.message : String(e)}`)
      }

      // 高影响即时邮件（critical 不受静默闸；当日去重）
      const high = analyses.filter(a => a.impact === 'high')
      if (high.length) {
        const repo = new CronConfigRepository()
        const dedupKey = `gold_news_alert:${tradeDate}`
        if (!(await repo.getJson<boolean>(dedupKey, false))) {
          // 高影响消息用轻量内联模板（同 mailTemplates 设计语言；不套用价格异动模板——语义不同）
          const title = '黄金消息高影响提醒'
          const body = high.map(a => `<p style="margin:4px 0 0;font-size:13px"><span style="color:${a.direction === '利好' ? '#c0392b' : a.direction === '利空' ? '#1e8e5a' : '#8a8a8a'};font-weight:600">${a.direction}</span> — ${a.analysis.slice(0, 120)}</p>`).join('')
          const head = `<p style="margin:0 0 4px;font-size:17px;font-weight:600">黄金消息：${high.length} 条高影响判定</p><p style="margin:0;font-size:13px;color:#999999">${tradeDate} ${hhmm}</p>`
          const foot = `<p style="margin:28px 0 0;padding-top:12px;border-top:1px solid #e5e5e5;font-size:12px;color:#999999">${title} · 由程序自动发送 · 本内容仅供参考，不构成投资建议</p>`
          await sendMail({ subject: `${title}：${high.length} 条（${tradeDate}）`, html: `<div style="max-width:640px;width:100%;margin:0 auto;font-family:-apple-system,'PingFang SC','Microsoft YaHei',sans-serif;font-size:14px;line-height:1.6;color:#333333"><div style="padding:24px 20px">${head}${body}${foot}</div></div>` })
          await repo.setJson(dedupKey, true, `黄金消息高影响提醒去重 ${tradeDate}`)
        }
      }
    }

    const { html, subject } = renderGoldDailyMail({
      tradeDate,
      time: hhmm,
      news: newsSample,
      analyses,
      quotes: (quotes as any[]).map(q => ({
        sourceId: q.sourceId,
        productName: q.productName,
        latestPrice: q.latestPrice === null ? null : Number(q.latestPrice),
        prevClose: q.prevClose === null ? null : Number(q.prevClose),
        changeAmt: q.changeAmt === null ? null : Number(q.changeAmt),
        changePct: q.changePct === null ? null : Number(q.changePct),
        sourceType: q.sourceType
      })),
      alerts: alerts.map(a => ({
        sourceId: a.sourceId,
        productName: a.productName,
        // DECIMAL 列 mysql2 返回字符串——出口统一 Number() 归一
        prevPrice: a.prevPrice === null ? null : Number(a.prevPrice),
        currPrice: a.currPrice === null ? null : Number(a.currPrice),
        changeAmt: a.changeAmt === null ? null : Number(a.changeAmt),
        changePct: a.changePct === null ? null : Number(a.changePct),
        direction: a.direction
      }))
    })

    try {
      await sendMail({ subject, html })
    } catch (e: unknown) {
      // 日报失败记日志不中断工作流（下一轮 workflowTrigger 次日重试，当日不再补发——语义为日报而非告警）
      error(`[goldDailyMail] 日报邮件发送失败：${e instanceof Error ? e.message : String(e)}`)
      return { mailed: false, quotes: quotes.length, alerts: alerts.length, tradeDate, reason: 'mail-failed' }
    }
    return { mailed: true, quotes: quotes.length, alerts: alerts.length, news: newsData.records.length, analyses: analyses.length, tradeDate }
  }
}
