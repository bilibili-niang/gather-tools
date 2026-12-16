/**
 * 市场异动监控节点（2026-11-10 盘中实时性增强）
 *
 * 挂在全方向采集工作流（#42）尾部：每轮盘中采集完成后对当日快照做异动检测，
 * 命中规则立即发提醒邮件（无异动静默不发）。与盘中采集轮同频（10:00/11:00/14:00 盘中 + 21:00 收盘），
 * 实现「盘中异动 → 当轮即报」的实时性闭环。
 *
 * 规则（第一版，阈值节点 config 可覆盖）：
 * 1. 盘中急涨急跌：|close-open|/open ≥ panicPct（缺省 3%，相对开盘的盘中振幅）
 * 2. watched 精选敏感：|changePct| ≥ watchedPct（缺省 1.5%，订阅配置 watched 标的）
 * 3. 放量大波动：|changePct| ≥ volPct（缺省 2%）且当日成交额 ∈ 全池 Top10
 *
 * 去重：cron_config key `market_anomaly_alerts:{tradeDate}` 存当日已告警 symbol 集合（带日期自然滚动），
 * 同一标的当日只报一次。邮件复用 sendMail（mail_report_config 通道）。
 */
import { Op } from 'sequelize'
import type { NodeExecutor } from '../types'
import { NodeRunError } from '../types'
import MarketQuoteDaily from '@/schema/market/MarketQuoteDaily'
import MarketEventImpact from '@/schema/market/MarketEventImpact'
import { sendMail } from '@/service/Report/mailer'
import { renderAnomalyMail } from '@/service/Market/mailTemplates'
import CronConfigRepository from '@/repository/CronConfigRepository'
import MarketService from '@/service/Market/MarketService'
import { getBeijingHHmm } from '../utils/beijingDate'

const ALERTS_KEY_PREFIX = 'market_anomaly_alerts:'

const MONITORED_DIRECTIONS = ['pan_market', 'tech', 'bond_dividend_lowvol']

const pct = (v: unknown): number | null => {
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

interface AnomalyItem {
  symbol: string
  name: string
  price: number | null
  changePct: number | null
  rules: string[]
}

export const marketAnomalyMonitorNode: NodeExecutor = {
  type: 'marketAnomalyMonitor',
  name: '市场异动监控',
  icon: 'BellRing',
  group: 'business',
  outputHint: '{ total, alerted, alerts, mailed }',
  configSchema: [
    { key: 'panicPct', label: '盘中急涨急跌阈值%（相对开盘）', type: 'number', defaultValue: 3 },
    { key: 'watchedPct', label: 'watched 敏感阈值%（当日涨跌幅）', type: 'number', defaultValue: 1.5 },
    { key: 'volPct', label: '放量大波动阈值%（当日涨跌幅）', type: 'number', defaultValue: 2 }
  ],
  async run(ctx) {
    const panicPct = Math.max(0.5, Number(ctx.config.panicPct) || 3)
    const watchedPct = Math.max(0.5, Number(ctx.config.watchedPct) || 1.5)
    const volPct = Math.max(1, Number(ctx.config.volPct) || 2)

    // 各监控方向取库内最新 tradeDate（三方向最新日期一致——同工作流同轮采集）
    const latest = (await MarketQuoteDaily.findOne({
      where: { direction: MONITORED_DIRECTIONS[0] } as any,
      order: [['tradeDate', 'DESC']],
      attributes: ['tradeDate'],
      raw: true
    })) as any
    if (!latest) throw new NodeRunError('异动监控：无行情快照（先跑采集）')
    const tradeDate = String(latest.tradeDate).slice(0, 10)

    const rows = (await MarketQuoteDaily.findAll({
      where: { direction: { [Op.in]: MONITORED_DIRECTIONS }, tradeDate } as any,
      attributes: ['symbol', 'symbolName', 'source', 'open', 'close', 'prevClose', 'changePct', 'turnover'],
      raw: true
    })) as any[]
    if (!rows.length) throw new NodeRunError(`异动监控：${tradeDate} 无快照`)

    // 多源同标的归并（均值口径，与 marketBreadth 一致）
    const bySymbol = new Map<string, { name: string; opens: number[]; closes: number[]; changes: number[]; turnovers: number[] }>()
    for (const r of rows) {
      const key = String(r.symbol)
      const cur = bySymbol.get(key) ?? { name: String(r.symbolName ?? key), opens: [], closes: [], changes: [], turnovers: [] }
      for (const [field, bucket] of [['open', cur.opens], ['close', cur.closes], ['changePct', cur.changes], ['turnover', cur.turnovers]] as const) {
        const v = pct(r[field])
        if (v !== null) bucket.push(v)
      }
      bySymbol.set(key, cur)
    }
    const symbols = [...bySymbol.entries()].map(([code, v]) => ({
      code,
      name: v.name,
      open: v.opens.length ? v.opens.reduce((a, b) => a + b, 0) / v.opens.length : null,
      close: v.closes.length ? v.closes.reduce((a, b) => a + b, 0) / v.closes.length : null,
      change: v.changes.length ? v.changes.reduce((a, b) => a + b, 0) / v.changes.length : null,
      turnover: v.turnovers.length ? v.turnovers.reduce((a, b) => a + b, 0) / v.turnovers.length : null
    }))

    // watched 清单（订阅配置三方向全部 watched 标的）
    const sub = await new MarketService().getSubscription()
    const watched = new Set<string>(
      sub.directions.flatMap(d => (d.symbols ?? []).filter(s => s?.watched).map(s => String(s.code)))
    )

    // 放量组合的成交额 Top10 基线
    const turnoverTop10 = symbols
      .map(s => s.turnover ?? 0)
      .sort((a, b) => b - a)
      .slice(0, 10)
    const turnoverGate = turnoverTop10.at(-1) ?? Infinity

    // 当日已告警集合（去重）
    const repo = new CronConfigRepository()
    const dedupKey = ALERTS_KEY_PREFIX + tradeDate
    const alerted = new Set<string>((await repo.getJson<string[]>(dedupKey, [])) ?? [])

    const anomalies = new Map<string, AnomalyItem>()
    const addRule = (s: (typeof symbols)[number], rule: string) => {
      const cur = anomalies.get(s.code) ?? { symbol: s.code, name: s.name, price: s.close, changePct: s.change, rules: [] }
      if (!cur.rules.includes(rule)) cur.rules.push(rule)
      anomalies.set(s.code, cur)
    }

    for (const s of symbols) {
      if (alerted.has(s.code)) continue
      // 规则1：盘中急涨急跌（相对开盘振幅）
      if (s.open !== null && s.close !== null && s.open > 0) {
        const swing = ((s.close - s.open) / s.open) * 100
        if (Math.abs(swing) >= panicPct) {
          addRule(s, `盘中${swing > 0 ? '急涨' : '急跌'}（较开盘 ${swing > 0 ? '+' : ''}${swing.toFixed(2)}%）`)
          continue // 已命中本档最高优先级，不再叠加
        }
      }
      // 规则2：watched 敏感
      if (watched.has(s.code) && s.change !== null && Math.abs(s.change) >= watchedPct) {
        addRule(s, `关注标的大幅${s.change > 0 ? '上涨' : '下跌'}（当日 ${s.change > 0 ? '+' : ''}${s.change.toFixed(2)}%）`)
        continue
      }
      // 规则3：放量大波动组合
      if (s.change !== null && Math.abs(s.change) >= volPct && s.turnover !== null && s.turnover >= turnoverGate) {
        addRule(s, `放量大幅${s.change > 0 ? '上涨' : '下跌'}（当日 ${s.change > 0 ? '+' : ''}${s.change.toFixed(2)}%，成交额榜前10）`)
      }
    }

    const items = [...anomalies.values()]
    if (!items.length) {
      return { total: symbols.length, alerted: 0, alerts: [], mailed: false, tradeDate }
    }

    // 发提醒邮件（无异动静默）。2026-11-11：C1 事件上下文注入 + 统一自适应模板
    const hhmm = getBeijingHHmm()

    // C1：当日 LLM 事件判定（analyzedAt 倒序），为每个异动标的找最近一条关联判定做背景解释
    const todayEvents = (await MarketEventImpact.findAll({
      where: { tradeDate } as any,
      order: [['analyzedAt', 'DESC']],
      attributes: ['direction', 'impact', 'analysis', 'targetsSnapshot'],
      raw: true
    })) as any[]
    const eventOf = (code: string) => {
      for (const ev of todayEvents) {
        if (Array.isArray(ev.targetsSnapshot) && (ev.targetsSnapshot as any[]).some(s => String(s?.symbol) === code)) {
          return { direction: String(ev.direction), impact: String(ev.impact), analysis: String(ev.analysis ?? '') }
        }
      }
      return undefined
    }

    const { html, subject } = renderAnomalyMail({
      tradeDate,
      time: hhmm,
      items: items.map(it => ({ ...it, eventContext: eventOf(it.symbol) }))
    })
    await sendMail({ subject, html })

    // 记录去重集合
    for (const it of items) alerted.add(it.symbol)
    await repo.setJson(dedupKey, [...alerted], `异动告警去重 ${tradeDate}`)

    return { total: symbols.length, alerted: items.length, alerts: items, mailed: true, tradeDate }
  }
}
