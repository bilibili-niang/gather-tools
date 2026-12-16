/**
 * 盘中事件关联分析节点（2026-11-10 实时性增强，用户拍板：只推高影响事件）
 *
 * 挂在全方向采集工作流（#42）新闻链路尾部：save_news 落库时产出「本轮新建新闻」清单
 * （upsertNews 的 newTitles，天然增量口径），本节点把新事件喂给 LLM 做关联分析——
 * 哪些事件与哪些板块/关注标的有关、利好利空、影响级别（high/medium/low）。
 * impact === 'high' 的事件立即发提醒邮件（复用 mail_report_config 通道）；
 * medium/low 只随返回值落 run step 供研判历史查证，不发邮件不打扰。
 * 事件按标题当日去重（cron_config `market_event_alerts:{tradeDate}`）。
 */
import type { NodeExecutor } from '../types'
import { NodeRunError, requireConfig } from '../types'
import { interpolateValue } from '../utils/template'
import { chat, ChatOptions } from '@/service/Llm/llmClient'
import { sendMail } from '@/service/Report/mailer'
import { renderEventMail } from '@/service/Market/mailTemplates'
import CronConfigRepository from '@/repository/CronConfigRepository'
import MarketService from '@/service/Market/MarketService'
import MarketRepository from '@/repository/MarketRepository'
import MarketQuoteDaily from '@/schema/market/MarketQuoteDaily'
import { todayBeijing, getBeijingHHmm } from '../utils/beijingDate'
import MarketEventImpact from '@/schema/market/MarketEventImpact'
import { realtimeEventBus } from '@/realtime/eventBus'
import { createMarketEventsEventKey } from '@/realtime/eventKey'
import { shouldSendNow } from '@/service/Market/mailGate'
import { STOCK_EVENT_SYSTEM, getWatchedQuoteContext, getRecentImpactsContext, PROMPT_VERSION } from '../utils/marketPromptContext'
import { extractTargetCodes } from '../utils/eventTargets'
import { extractJson } from '../utils/extractJson'
import { anyTitleSimilar } from '@/utils/textSimilarity'
import { Op } from 'sequelize'

const ALERTS_KEY_PREFIX = 'market_event_alerts:'

interface EventImpact {
  targets: string[]
  impact: 'high' | 'medium' | 'low'
  direction: '利好' | '利空' | '中性'
  analysis: string
  events: string[]
}

export const marketEventAnalysisNode: NodeExecutor = {
  type: 'marketEventAnalysis',
  name: '事件关联分析',
  icon: 'Sparkles',
  group: 'business',
  outputHint: '{ newCount, analyzed, highImpact, mailed }',
  configSchema: [
    {
      key: 'newsRef',
      label: '本轮新建新闻引用',
      type: 'text',
      required: true,
      placeholder: '{{save_news.newsNewTitles}}',
      help: '上游 marketSave 输出的 newsNewTitles（真·增量事件清单）'
    }
  ],
  async run(ctx) {
    requireConfig(ctx, ['newsRef'])
    const resolved = interpolateValue(String(ctx.config.newsRef), { scope: ctx.vars })
    const newTitles: string[] = Array.isArray(resolved)
      ? resolved.filter((t: unknown) => typeof t === 'string' && t.trim())
      : []
    if (!newTitles.length) {
      return { newCount: 0, analyzed: 0, highImpact: 0, mailed: false, impacts: [] }
    }

    // 关注标的清单（全局 watched）——LLM 关联映射的目标
    const sub = await new MarketService().getSubscription()
    const watchedCodes = sub.directions
      .flatMap(d => (d.symbols ?? []).filter(s => s?.watched).map(s => String(s.code)))
    const watchedText = sub.directions
      .flatMap(d => (d.symbols ?? []).filter(s => s?.watched).map(s => `${s.code} ${s.name ?? s.code}`))
      .join('、')
    const sectorLabels = sub.directions.map(d => d.label ?? d.key).join('、')

    // 墙钟时间工具收敛自 beijingDate.ts（真源）
    const hhmm = getBeijingHHmm()
    const dateStr = todayBeijing()

    // T0-1：注入 watched 标的近5日行情上下文（治盲判）；system 外置模板（T0-2 版本化根）
    const quoteContext = await getWatchedQuoteContext()
    // 连续性（2026-11-16 方案A）：近期判定历史 + T+1 后验——治「每次只基于单一事件」
    const historyContext = await getRecentImpactsContext()

    const options: ChatOptions = {
      system: STOCK_EVENT_SYSTEM,
      user:
        `当前关注标的：${watchedText || '（无）'}\n` +
        `系统追踪方向：${sectorLabels}\n` +
        `现在时间：${dateStr} ${hhmm}（盘中）\n` +
        (quoteContext ? quoteContext + '\n' : '') +
        (historyContext ? historyContext + '\n' : '') +
        `本轮新增新闻（${newTitles.length} 条）：\n${newTitles.map(t => `- ${t}`).join('\n')}\n` +
        '按 system 规则输出关联分析 JSON。'
    }

    let parsed: { impacts?: EventImpact[] }
    try {
      const result = await chatWithCensorshipRetry(options)
      parsed = extractJson(result.text)
    } catch (e) {
      throw new NodeRunError(`事件关联分析失败：${String((e as any)?.message ?? e).slice(0, 160)}`)
    }
    let impacts: EventImpact[] = Array.isArray(parsed.impacts) ? parsed.impacts : []

    // T2-11 多模型交叉：cron_config llm_cross_check 开启时，第二通道并发同题判定；
    // 同一事件（events 标题 bigram 交集匹配）两模型 direction 不一致 → conviction 降档 + analysis 前缀「[交叉存疑]」
    const crossCfg = await new CronConfigRepository().getJson<{ enabled?: boolean; secondaryProvider?: string }>('llm_cross_check', {
      enabled: false,
      secondaryProvider: 'm3'
    })
    if (crossCfg.enabled && impacts.length) {
      try {
        const second = await chatWithCensorshipRetry({ ...options, provider: crossCfg.secondaryProvider })
        const secondParsed = extractJson<{ impacts?: unknown }>(second.text)
        const secondImpacts: EventImpact[] = Array.isArray(secondParsed?.impacts) ? secondParsed.impacts as EventImpact[] : []
        impacts = impacts.map(i => {
          // 标题 bigram Jaccard ≥0.5 任一对命中即同一事件（utils 单源，原内联实现 2026-11-19 收敛）
          const matched = secondImpacts.find(
            s2 => anyTitleSimilar((i.events ?? []).map(String), (s2.events ?? []).map(String))
          )
          if (!matched || matched.direction === i.direction) return i
          const downgraded = i.impact === 'high' ? 'medium' : 'low'
          return { ...i, impact: downgraded, analysis: `[交叉存疑·${crossCfg.secondaryProvider}判${matched.direction}] ${i.analysis ?? ''}` }
        })
      } catch {
        // 交叉通道失败不阻塞主判定（主结果已到手），视为未交叉
      }
    }

    // 落库（时间轴数据源）：targets 文本中出现的 6 位代码提取当日涨跌快照
    const latest = (await MarketQuoteDaily.findOne({
      where: { direction: 'pan_market' } as any,
      order: [['tradeDate', 'DESC']],
      attributes: ['tradeDate'],
      raw: true
    })) as any
    const tradeDate = latest ? String(latest.tradeDate).slice(0, 10) : dateStr
    // 行级快照（2026-11-16 审查修复 #1）：查询仍按本轮并集一次取回，
    // 但写库时按各自 targets 过滤——不再把全轮并集塞进每一行（跨事件污染）
    const targetCodes = new Set<string>()
    for (const i of impacts) for (const c of extractTargetCodes(i.targets)) targetCodes.add(c)
    const snapRows = targetCodes.size
      ? (await MarketQuoteDaily.findAll({
          where: { tradeDate, symbol: { [Op.in]: [...targetCodes] } } as any,
          attributes: ['symbol', 'symbolName', 'changePct'],
          order: [['source', 'ASC'], ['direction', 'ASC']], // 同标的多源/多方向取首行（确定性：与存量回填脚本同口径）
          raw: true
        })) as any[]
      : []
    const snapshotMap = new Map<string, { symbol: string; name: string; changePct: number | null }>()
    for (const r of snapRows) {
      if (!snapshotMap.has(String(r.symbol))) {
        snapshotMap.set(String(r.symbol), {
          symbol: String(r.symbol),
          name: String(r.symbolName ?? r.symbol),
          changePct: r.changePct === null || r.changePct === undefined ? null : Number(r.changePct)
        })
      }
    }
    /** 该行自己的快照（按行 targets 顺序，只含自己提到的代码） */
    const snapshotOf = (i: EventImpact) =>
      extractTargetCodes(i.targets)
        .map(c => snapshotMap.get(c))
        .filter((s): s is { symbol: string; name: string; changePct: number | null } => s !== undefined)
    // analyzedAt 直传 Sequelize（models 层 timezone '+08:00' 序列化为北京墙钟落库）。
    // ⚠️ 禁止手写 new Date(Date.now() + 8h)：叠加 ORM 时区即双移位（2026-11-10 实锤——
    // 真实 15:07 落成 23:09、16:02 溢出次日，致聚合桶与下钻明细对不上）。
    // 仅当 Date 只被 getUTCHours/toISOString 读字符串字段时可手写 +8h（见上方 now）。
    const analyzedAt = new Date()

    // T1-7 事件演化合并：新 impact 与当日已有事件做标题 bigram Jaccard（≥0.5）+ targets 交集
    // 判定为「跟进报道」→ 并入既有行（events 并集 + analysis 时间线追加），不另起新行
    const existingToday = (await MarketEventImpact.findAll({
      where: { tradeDate } as any,
      attributes: ['id', 'targets', 'events', 'analysis'],
      raw: true
    })) as any[]
    const toMerge = new Map<number, { events: string[]; analysis: string | null }>()
    const freshRows: typeof impacts = []
    for (const i of impacts) {
      const newTitles = (i.events ?? []).map(String)
      const newTargets = (i.targets ?? []).map(String)
      let mergedInto: any = null
      for (const ex of existingToday) {
        const exTitles = Array.isArray(ex.events) ? ex.events.map(String) : []
        const exTargets = Array.isArray(ex.targets) ? ex.targets.map(String) : []
        // 标题 bigram Jaccard ≥0.5 + targets 交集 →「跟进报道」（jaccard utils 单源）
        const similar = anyTitleSimilar(newTitles, exTitles)
        const overlaps = newTargets.some(t => exTargets.includes(t))
        if (similar && overlaps) {
          mergedInto = ex
          break
        }
      }
      if (mergedInto) {
        const union = [...new Set([...(Array.isArray(mergedInto.events) ? mergedInto.events.map(String) : []), ...newTitles])]
        const prev = String(mergedInto.analysis ?? '')
        const mergedAnalysis = prev ? `${prev}；跟进：${i.analysis ?? ''}` : i.analysis ?? null
        toMerge.set(Number(mergedInto.id), { events: union, analysis: mergedAnalysis })
      } else {
        freshRows.push(i)
      }
    }
    const marketRepo = new MarketRepository()
    for (const [id, patch] of toMerge) {
      await marketRepo.mergeEventImpact(id, { events: patch.events, analysis: patch.analysis, analyzedAt, promptVersion: PROMPT_VERSION })
    }
    await marketRepo.saveEventImpacts(
      freshRows.map(i => ({
        tradeDate,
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

    // T1-8：判定完成页内实时广播（events 页订阅 market:events:{tradeDate}，手动刷新只作兜底）
    try {
      await realtimeEventBus.publish({
        key: createMarketEventsEventKey(tradeDate),
        data: { analyzed: impacts.length, merged: toMerge.size, highImpact: impacts.filter(i => i.impact === 'high').length }
      })
    } catch {
      // 实时推送失败不回滚已落库的判定
    }

    // 当日已推送事件去重（同标题不重复推送）
    const repo = new CronConfigRepository()
    const dedupKey = ALERTS_KEY_PREFIX + dateStr
    const pushed = new Set<string>((await repo.getJson<string[]>(dedupKey, [])) ?? [])

    // T1-5a：推送池扩展——high（critical 不过闸）恒推；medium 命中自选持仓也推（normal 受静默闸）
    const targetsHitWatched = (i: { targets?: unknown }): boolean =>
      (Array.isArray(i.targets) ? i.targets.map(String) : []).some(t => watchedCodes.some(c => t.includes(c)))
    const pushPool = impacts.filter(i => {
      const fresh = !(i.events ?? []).every(t => pushed.has(t))
      if (!fresh) return false
      const merged = toMerge.size > 0 && [...toMerge.values()].some(p => (Array.isArray(p.events) ? p.events.map(String) : []).some(t => (i.events ?? []).map(String).includes(t)))
      if (merged) return false // 跟进报道已并入既有事件，不再单独推送（噪音控制）
      return i.impact === 'high' || (i.impact === 'medium' && targetsHitWatched(i))
    })
    const freshHigh = pushPool.filter(i => i.impact === 'high')
    const watchedMedium = pushPool.filter(i => i.impact === 'medium')
    let mailed = false
    // medium 联动受静默闸（normal）；high 恒发（critical）
    const mediumAllowed = watchedMedium.length ? await shouldSendNow('normal') : true
    const mailItems = [
      ...freshHigh.map(i => ({ impact: 'high' as const, item: i })),
      ...(mediumAllowed ? watchedMedium.map(i => ({ impact: 'medium' as const, item: i })) : [])
    ]
    if (mailItems.length) {
      // 2026-11-11 §2.5：邮件排版收归统一模板（自适应 + 去 AI 味），不再节点内拼表格
      const { html, subject } = renderEventMail({
        tradeDate: dateStr,
        time: hhmm,
        items: mailItems.map(({ item: i }) => ({
          direction: i.direction,
          targets: (i.targets ?? []).map(String),
          analysis: i.analysis ?? null,
          events: (i.events ?? []).map(String)
        }))
      })
      await sendMail({ subject, html })
      mailed = true
      for (const { item: i } of mailItems) for (const t of i.events ?? []) pushed.add(t)
      await repo.setJson(dedupKey, [...pushed], `事件提醒去重 ${dateStr}`)
    }

    return {
      newCount: newTitles.length,
      analyzed: impacts.length,
      highImpact: impacts.filter(i => i.impact === 'high').length,
      mailed,
      impacts
    }
  }
}

/** chat 包装：HTTP 451 censorship_blocked（输出侧采样拦截，时拦时不拦）等 2s 重试一次（聚合研判节点复用） */
export async function chatWithCensorshipRetry(options: ChatOptions) {
  try {
    return await chat(options)
  } catch (e) {
    if (!/451|censorship_blocked/i.test(String((e as any)?.message ?? e))) throw e
    await new Promise(resolve => setTimeout(resolve, 2000))
    return chat(options)
  }
}
