/**
 * 新闻聚合研判节点（2026-11-10 市场消息高频轮询需求）
 *
 * 配套「盘中新闻高频巡检」工作流（pull_news → save_news 纯落库，不挂 LLM）：
 * 巡检把新闻加密到分钟级落库，LLM 分析若跟着跑成本会随频率线性膨胀——
 * 本节点由独立工作流每 15 分钟触发一次，按「上次成功分析时点」滑动窗口读
 * market_news 增量（与巡检轮次无关），攒一批喂 LLM 聚合分析，落 market_event_impact，
 * high 级即时邮件。无增量静默（不调 LLM / 不落记录 / 不发邮件）。
 *
 * 双闸去重（与 42 整点 event_analysis 的 market_event_alerts:{date} 互不干扰）：
 * - 窗口起点唯一数据源：cron_config `market_event_batch_last_time`（毫秒时间戳，
 *   仅 LLM 成功批次推进、推进到本批最大 publishedAt——500 条截断不跳段（#9）；
 *   失败批次不推进 → 下一批窗口自动扩大覆盖重试）
 * - 当日已分析标题集合：cron_config `market_event_batch_analyzed:{tradeDate}`
 *   （按日分键防膨胀，dataClean 顺手清 T-7 旧键）
 *
 * 非交易日降级：北京墙钟周末 → 提示词注明「无行情对照」，判定一律降 low 不发邮件，
 * 仅做事件归档级落库（2026-11-16 修复 #4：原「当日无快照」口径会把交易日早盘批次误降级）。
 */
import type { NodeExecutor } from '../types'
import { NodeRunError } from '../types'
import { ChatOptions } from '@/service/Llm/llmClient'
import { getWatchedQuoteContext, getRecentImpactsContext, PROMPT_VERSION, JUDGMENT_CONTINUITY_RULE } from '../utils/marketPromptContext'
import { extractTargetCodes } from '../utils/eventTargets'
import { extractJson } from '../utils/extractJson'
import { isBeijingWeekend, todayBeijing, getBeijingHHmm } from '../utils/beijingDate'
import { sendMail } from '@/service/Report/mailer'
import { renderEventMail } from '@/service/Market/mailTemplates'
import CronConfigRepository from '@/repository/CronConfigRepository'
import MarketRepository from '@/repository/MarketRepository'
import MarketService from '@/service/Market/MarketService'
import MarketNews from '@/schema/market/MarketNews'
import MarketQuoteDaily from '@/schema/market/MarketQuoteDaily'
import { Op } from 'sequelize'
import { chatWithCensorshipRetry } from './marketEventAnalysis'

const LAST_TIME_KEY = 'market_event_batch_last_time'
const ANALYZED_KEY_PREFIX = 'market_event_batch_analyzed:'

interface EventImpact {
  targets: string[]
  impact: 'high' | 'medium' | 'low'
  direction: '利好' | '利空' | '中性'
  analysis: string
  events: string[]
}

export const marketNewsBatchAnalysisNode: NodeExecutor = {
  type: 'marketNewsBatchAnalysis',
  name: '新闻聚合研判',
  icon: 'Layers',
  group: 'business',
  outputHint: '{ newsCount, analyzed, highImpact, mailed, nonTradingDay }',
  configSchema: [],
  async run(ctx) {
    const dateStr = todayBeijing()
    const todayStart = new Date(`${dateStr}T00:00:00+08:00`)
    const tomorrowStart = new Date(`${dateStr}T00:00:00+08:00`)
    tomorrowStart.setUTCDate(tomorrowStart.getUTCDate() + 1)

    const repo = new CronConfigRepository()

    // 滑动窗口起点：上次成功分析时点；首启缺省回看 15 分钟
    const lastMs = await repo.getJson<number | null>(LAST_TIME_KEY, null)
    const windowStart = lastMs && Number.isFinite(lastMs) ? new Date(lastMs) : new Date(Date.now() - 15 * 60 * 1000)

    // 当日已分析标题集合（双保险之一：窗口与去重并存，重复批不会重复分析）
    const analyzedKey = ANALYZED_KEY_PREFIX + dateStr
    const analyzed = new Set<string>((await repo.getJson<string[]>(analyzedKey, [])) ?? [])

    const where: any = { publishedAt: { [Op.gt]: windowStart, [Op.gte]: todayStart, [Op.lt]: tomorrowStart } }
    if (analyzed.size) where.title = { [Op.notIn]: [...analyzed] }
    const rows = (await MarketNews.findAll({
      where,
      attributes: ['title', 'summary', 'source', 'multiSourceConfirmed', 'publishedAt'],
      order: [['publishedAt', 'ASC']],
      limit: 500,
      raw: true
    })) as any[]
    if (!rows.length) {
      return { windowStart: windowStart.toISOString(), newsCount: 0, analyzed: 0, highImpact: 0, mailed: false, nonTradingDay: false }
    }

    // 当日行情快照（快照采集节奏 10/11/14/21 点不变；喂盘面上下文与行级快照提取）
    const todayQuotes = (await MarketQuoteDaily.findAll({
      where: { direction: 'pan_market', tradeDate: dateStr } as any,
      attributes: ['symbol', 'symbolName', 'changePct'],
      raw: true
    })) as any[]
    // 非交易日判定（2026-11-16 审查修复 #4）：原「当日无快照 = 非交易日」在交易日
    // 8:00~9:59（首采前）误判，早盘批次被整体降 low 不发邮件——改按北京墙钟周末判定；
    // 周末批次维持降级，交易日早盘照常研判（无快照走「暂无关注标的快照」既有分支）。
    // 节假日（工作日无快照）按交易日正常研判，属本口径接受的取舍（见实施记录）。
    const nonTradingDay = isBeijingWeekend(dateStr)

    // 关注标的当日涨跌概览（喂 LLM 的盘面上下文）
    const sub = await new MarketService().getSubscription()
    const watchedCodes = sub.directions
      .flatMap(d => (d.symbols ?? []).filter(s => s?.watched).map(s => String(s.code)))
    const watchedQuotes = nonTradingDay
      ? []
      : todayQuotes.filter(q => watchedCodes.includes(String(q.symbol))).slice(0, 30)
    const watchedText = sub.directions
      .flatMap(d => (d.symbols ?? []).filter(s => s?.watched).map(s => `${s.code} ${s.name ?? s.code}`))
      .join('、')
    const sectorLabels = sub.directions.map(d => d.label ?? d.key).join('、')
    const quoteOverview = nonTradingDay
      ? '非交易日，无行情对照。'
      : watchedQuotes.length
        ? watchedQuotes.map(q => `${q.symbol} ${q.symbolName}：${Number(q.changePct) >= 0 ? '+' : ''}${Number(q.changePct).toFixed(2)}%`).join('；')
        : '当日暂无关注标的快照。'

    const hhmm = getBeijingHHmm()

    // T0-1：补 watched 标的近5日行情序列（quoteOverview 只有当日涨跌，序列走势缺位——治盲判）
    const quoteContext = await getWatchedQuoteContext()
    // 连续性（2026-11-16 方案A）：近期判定历史 + T+1 后验——治「每次只基于单一事件」
    const historyContext = await getRecentImpactsContext()

    const options: ChatOptions = {
      system:
        '你是 A 股市场的聚合事件分析员。输入是最近一批盘中新闻快讯（可能包含碎片化的同主题多条快讯）与当前盘面快照。\n' +
        '任务：把碎片快讯聚合成完整事件，判断每个事件与哪些板块/关注标的相关、利好利空、影响级别。\n' +
        '影响级别口径：high=可能显著改变当日/次日走势的重量级事件（重大政策、宏观数据超预期大幅偏离、权重公司重大公告、地缘突发）；' +
        'medium=板块级扰动；low=常规资讯。\n' +
        JUDGMENT_CONTINUITY_RULE +
        '只输出一个 JSON 对象：{"impacts":[{"targets":["板块名或标的代码"],"impact":"high|medium|low","direction":"利好|利空|中性","analysis":"一句话分析","events":["涉及的事件标题"]}]}。\n' +
        '同主题碎片快讯合并为一个事件，events 列出其下全部标题。无关紧要的归入 low 并合并。不要输出 JSON 以外的任何文字。',
      user:
        `当前关注标的：${watchedText || '（无）'}\n` +
        `系统追踪方向：${sectorLabels}\n` +
        `盘面快照（${dateStr} ${hhmm}）：${quoteOverview}\n` +
        (quoteContext ? quoteContext + '\n' : '') +
        (historyContext ? historyContext + '\n' : '') +
        `本批新增新闻（${rows.length} 条）：\n${rows.map(r => `- [${r.source}${r.multiSourceConfirmed ? '/多源确认' : ''}] ${r.title}`).join('\n')}\n` +
        '按 system 规则输出聚合分析 JSON。'
    }

    let parsed: { impacts?: EventImpact[] }
    try {
      const result = await chatWithCensorshipRetry(options)
      parsed = extractJson(result.text)
    } catch (e) {
      // LLM 失败批次：不标记已分析、不推进 last_time（下一批窗口自动扩大覆盖重试）
      throw new NodeRunError(`新闻聚合分析失败：${String((e as any)?.message ?? e).slice(0, 160)}`)
    }
    let impacts: EventImpact[] = Array.isArray(parsed.impacts) ? parsed.impacts : []
    if (nonTradingDay) impacts = impacts.map(i => ({ ...i, impact: 'low' as const }))

    // 落库：行级快照（2026-11-16 审查修复 #1）——先按本轮并集从当日行情建索引，
    // 写库时按各自 targets 过滤，不再把全轮并集塞进每一行（跨事件污染）
    const targetCodes = new Set<string>()
    for (const i of impacts) for (const c of extractTargetCodes(i.targets)) targetCodes.add(c)
    const snapMap = new Map<string, { symbol: string; name: string; changePct: number | null }>()
    for (const q of todayQuotes) {
      if (targetCodes.has(String(q.symbol)) && !snapMap.has(String(q.symbol))) {
        snapMap.set(String(q.symbol), {
          symbol: String(q.symbol),
          name: String(q.symbolName ?? q.symbol),
          changePct: q.changePct === null || q.changePct === undefined ? null : Number(q.changePct)
        })
      }
    }
    /** 该行自己的快照（按行 targets 顺序，只含自己提到的代码） */
    const snapshotOf = (i: EventImpact) =>
      extractTargetCodes(i.targets)
        .map(c => snapMap.get(c))
        .filter((s): s is { symbol: string; name: string; changePct: number | null } => s !== undefined)
    // analyzedAt 直传 Sequelize（models 层 timezone '+08:00' 序列化为北京墙钟落库，勿手写 +8h 双移位）
    const analyzedAt = new Date()
    await new MarketRepository().saveEventImpacts(
      impacts.map(i => ({
        tradeDate: dateStr,
        analyzedAt,
        impact: String(i.impact ?? 'low'),
        direction: String(i.direction ?? '中性'),
        targets: i.targets ?? [],
        events: i.events ?? [],
        targetsSnapshot: snapshotOf(i),
        analysis: i.analysis ?? null,
        promptVersion: PROMPT_VERSION,
        sourceRunId: ctx.runId ?? null
      }))
    )

    // high 级即时邮件（非交易日已整体降 low，不会进入此分支）——先于集合写入判定，
    // 本批事件标题还没入集合：已推送=事件标题全在「本批之前」的已分析集合里
    const priorAnalyzed = new Set(analyzed)
    const highImpacts = impacts.filter(i => i.impact === 'high')
    const freshHigh = highImpacts.filter(i => !i.events.every(t => priorAnalyzed.has(t)))

    // LLM 成功 → 标记本批已分析（新闻标题 + 事件标题都入集合，邮件双闸之一）
    for (const r of rows) analyzed.add(String(r.title))
    for (const i of impacts) for (const t of i.events ?? []) if (t) analyzed.add(t)
    await repo.setJson(analyzedKey, [...analyzed], `聚合分析已分析标题集合 ${dateStr}`)
    // 窗口推进到「本批已处理的最大 publishedAt」而非 Date.now()（2026-11-16 审查修复 #9）：
    // limit 500 截断时推进到 now 会把第 501 条起整段跳过且不入已分析集合（永久漏分析）。
    // rows 按 publishedAt ASC 取末元素即本批上界；推进到该点（开区间）不重扫已处理行，
    // 未截断批次的 (lastPublished, now] 区间无匹配行、重扫为空无副作用。
    // 非法时间戳 fail fast（静默回退 now 会复现跳跃丢分析）。
    const advanceTo = new Date(rows[rows.length - 1].publishedAt).getTime()
    if (!Number.isFinite(advanceTo)) {
      throw new NodeRunError(`新闻聚合：本批末条 publishedAt 非法（${String(rows[rows.length - 1].publishedAt)}），窗口不推进`)
    }
    await repo.setJson(LAST_TIME_KEY, advanceTo, '新闻聚合研判窗口上界（本批最大 publishedAt 毫秒，滑动窗口起点）')
    let mailed = false
    if (freshHigh.length) {
      // 2026-11-12 统一自适应模板（与研判/事件/异动邮件同设计语言，修移动端宽表格不适配）
      const { html, subject } = renderEventMail({
        tradeDate: dateStr,
        time: hhmm,
        title: '盘中聚合研判',
        note: `本批新闻 ${rows.length} 条 · LLM 每 15 分钟聚合盘中快讯判定`,
        items: freshHigh.map(i => ({
          direction: i.direction,
          targets: (i.targets ?? []).map(String),
          analysis: i.analysis ?? null,
          events: (i.events ?? []).map(String)
        }))
      })
      await sendMail({ subject, html })
      mailed = true
    }

    return {
      windowStart: windowStart.toISOString(),
      newsCount: rows.length,
      analyzed: impacts.length,
      highImpact: highImpacts.length,
      mailed,
      nonTradingDay
    }
  }
}
