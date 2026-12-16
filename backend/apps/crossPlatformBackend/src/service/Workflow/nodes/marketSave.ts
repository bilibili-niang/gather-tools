/**
 * 行情落库节点（市场情报自动化 Workflow，需求 §5/§9 / 附录 C.3b）
 *
 * 职责：pull/LLM 上游产出 → MarketService.saveRunResults 三表落库。
 * 语义（§11 边界）：行情/新闻先落库；outlookRef 缺失（LLM 节点被跳过等）→ 仅存行情/新闻不报错；
 * outlook 存在但非法（action/conviction/watchedFocus 越界）→ 行情已落库后抛 NodeRunError（fail fast 暴露 LLM 契约违约）。
 * 输出：{ quoteCount, newsCount, outlookId }
 */
import type { NodeExecutor } from '../types'
import { NodeRunError, requireConfig } from '../types'
import { interpolateText, interpolateValue } from '../utils/template'
import MarketService from '@/service/Market/MarketService'
import { sendMail } from '@/service/Report/mailer'
import { renderOutlookAlertMail } from '@/service/Market/mailTemplates'
import { shouldSendNow } from '@/service/Market/mailGate'
import CronConfigRepository from '@/repository/CronConfigRepository'
import { getBeijingHour, todayBeijing } from '@/service/Workflow/utils/beijingDate'
import type { NormalizedNews, NormalizedQuote } from '../utils/marketParsers/normalize'

/**
 * slot 解析纯函数：显式 am|pm 直通；空串=按北京时间墙钟自动判定（15 点界，与 run 端点口径一致）；
 * 其它值返回 null（调用方报错）。
 */
export const resolveSlot = (explicit: string, beijingHour?: number): 'am' | 'pm' | null => {
  if (explicit === 'am' || explicit === 'pm') return explicit
  if (explicit !== '') return null
  const hour = beijingHour ?? getBeijingHour()
  return hour < 15 ? 'am' : 'pm'
}

export const marketSaveNode: NodeExecutor = {
  type: 'marketSave',
  name: '行情落库',
  icon: 'Save',
  group: 'data',
  outputHint: '{ quoteCount, newsCount, outlookId }',
  configSchema: [
    { key: 'direction', label: '方向 key', type: 'text', required: true, placeholder: '{{run.directionKey}}', help: 'tech | bond_dividend_lowvol' },
    {
      key: 'slot',
      label: '时段',
      type: 'select',
      required: false,
      help: '留空=自动判定（北京时间 15 点前 am，之后 pm——同 run 端点口径，适配单定义双时点触发）',
      options: [
        { label: '自动（按触发时刻）', value: '' },
        { label: 'am（盘前预测）', value: 'am' },
        { label: 'pm（晚间复盘+次日展望）', value: 'pm' }
      ]
    },
    // required 须与 run() 的 requireConfig 口径一致：quotesRef 已于 2026-11-10 可选化
    // （纯新闻落库场景只带 newsRef，生产 def42 save_news 即此形态）。
    // 标 required:true 会让前端 NodeConfigDrawer save() 硬阻断，画布上配不出该节点。
    { key: 'quotesRef', label: '行情引用', type: 'text', required: false, placeholder: '{{marketPull.quotes}}', help: '留空则本轮不存行情（纯新闻落库场景）' },
    { key: 'newsRef', label: '新闻引用', type: 'text', placeholder: '{{newsPull.news}}', help: '留空则本轮不存新闻' },
    {
      key: 'outlookRef',
      label: '研判引用',
      type: 'text',
      placeholder: '{{jsonExtract.value}}',
      help: '形态 {action, conviction, amountSuggestion?, watchedFocus?, reasons?, newsRefs?, riskNotes?}；留空/未命中则仅存行情与新闻'
    }
  ],
  async run(ctx) {
    // quotesRef 可选化（2026-11-10）：纯新闻落库场景（42 盘中事件链）只带 newsRef 合法
    requireConfig(ctx, ['direction'])
    const direction = interpolateText(String(ctx.config.direction), ctx.vars).trim()
    const explicitSlot = ctx.config.slot === undefined || ctx.config.slot === null ? '' : interpolateText(String(ctx.config.slot), ctx.vars).trim()
    const slot = resolveSlot(explicitSlot)
    if (!slot) throw new NodeRunError(`slot 必须为 am|pm 或留空自动判定，收到：${explicitSlot}`)

    let quotes: NormalizedQuote[] = []
    if (ctx.config.quotesRef) {
      const resolved = interpolateValue(String(ctx.config.quotesRef), { scope: ctx.vars })
      if (!Array.isArray(resolved)) throw new NodeRunError(`行情引用解析结果不是数组：${ctx.config.quotesRef}`)
      quotes = resolved
    }
    let news: NormalizedNews[] = []
    if (ctx.config.newsRef) {
      const resolved = interpolateValue(String(ctx.config.newsRef), { scope: ctx.vars })
      if (!Array.isArray(resolved)) throw new NodeRunError(`新闻引用解析结果不是数组：${ctx.config.newsRef}`)
      news = resolved
    }
    let outlook: Record<string, any> | null = null
    if (ctx.config.outlookRef) {
      const resolved = interpolateValue(String(ctx.config.outlookRef), { scope: ctx.vars })
      if (resolved !== null && resolved !== undefined) {
        if (typeof resolved !== 'object' || Array.isArray(resolved)) {
          throw new NodeRunError(`研判引用解析结果不是对象：${JSON.stringify(resolved)?.slice(0, 80)}`)
        }
        outlook = resolved as Record<string, any>
      }
    }

    const service = new MarketService()
    try {
      const saved = await service.saveRunResults({
        direction,
        slot: slot as 'am' | 'pm',
        quotes: quotes as NormalizedQuote[],
        news,
        outlook: outlook
          ? {
              action: outlook.action,
              conviction: outlook.conviction,
              amountSuggestion: outlook.amountSuggestion ?? null,
              watchedFocus: outlook.watchedFocus ?? null,
              reasons: outlook.reasons ?? null,
              newsRefs: outlook.newsRefs ?? null,
              riskNotes: outlook.riskNotes ?? null
            }
          : undefined,
        runId: ctx.runId ?? null
      })

      // T1-5b 研判×自选持仓联动：高把握非观望研判 → 即时提醒（当日 方向+时段 去重；受静默闸 normal）
      let convictionMailed = false
      if (saved.outlook && saved.outlook.conviction === 'high' && outlook && outlook.action !== 'hold') {
        const repo = new CronConfigRepository()
        const dedupKey = `outlook_alert:${todayBeijing()}:${direction}:${slot}`
        const already = await repo.getJson<boolean>(dedupKey, false)
        if (!already && (await shouldSendNow('normal'))) {
          const { html, subject } = renderOutlookAlertMail({
            tradeDate: todayBeijing(),
            slot: slot as 'am' | 'pm',
            direction,
            action: String(outlook.action),
            conviction: String(outlook.conviction),
            amount: outlook.amountSuggestion ?? null,
            reasons: outlook.reasons ?? null,
            watchedFocus: Array.isArray(outlook.watchedFocus) ? outlook.watchedFocus.map(String) : []
          })
          await sendMail({ subject, html })
          convictionMailed = true
          await repo.setJson(dedupKey, true, `研判联动提醒去重 ${direction}/${slot}`)
        }
      }

      return {
        quoteCount: saved.quoteCount,
        newsCount: saved.newsCount,
        newsNewTitles: saved.newsNewTitles ?? [],
        outlookId: saved.outlook ? (saved.outlook as any).id : null,
        convictionMailed
      }
    } catch (e) {
      throw new NodeRunError(`行情落库失败：${e instanceof Error ? e.message : String(e)}`)
    }
  }
}
