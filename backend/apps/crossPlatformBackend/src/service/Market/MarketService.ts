/**
 * 市场情报 Service（市场情报自动化 Workflow，需求 §5/§9/§10 / 附录 C.5）
 *
 * 职责：
 * - 订阅配置（cron_config KV，key=market_subscription，单一数据源，§6 废弃兜底链）
 * - saveRunResults：行情/新闻/研判三表落库（研判走 watchedFocus 硬校验 + 金额档位收敛）
 * - backfillOutcomes：命中回填（am 当日 / pm 次日；基准行情取当日已落库快照，缺快照记 skipped）
 * - runOnce：手动触发一轮（pull 节点直跑 + 落库），供管理端「立即执行」按钮
 * 命中基准（用户定稿）：tech=1.000688 科创50指数 ｜ bond_dividend_lowvol=2.H30269 红利低波指数
 */
import { BusinessError } from '@behind/utils'
// Market 枚举/结构真源自 2026-11-19 迁入 @zandian/contracts（P1 契约化批次），
// 此处 re-export 维持既有 import 路径零改动（消费方 8+ 文件）
import { DIRECTION_BENCHMARKS, MARKET_DIRECTIONS, OUTLOOK_ACTIONS, CONVICTIONS } from '@zandian/contracts'
import type { OutlookAction, Conviction, MarketSymbol } from '@zandian/contracts'
import CronConfigRepository from '@/repository/CronConfigRepository'
import MarketRepository from '@/repository/MarketRepository'
import { marketPullNode } from '../Workflow/nodes/marketPull'
import { newsPullNode } from '../Workflow/nodes/newsPull'
import { fetchTencentQuotes, parseTencentText } from '../Workflow/utils/marketParsers/tencent'
import { fetchEmKline, parseEmKline } from '../Workflow/utils/marketParsers/eastmoney'
import type { NormalizedNews, NormalizedQuote } from '../Workflow/utils/marketParsers/normalize'

export const MARKET_SUBSCRIPTION_KEY = 'market_subscription'
/** 金额档位（§10：小额低频，单笔几百/几千，上限 3000） */
export const AMOUNT_LADDER = [500, 1000, 2000, 3000] as const
export const MAX_AMOUNT = 3000
export { DIRECTION_BENCHMARKS, OUTLOOK_ACTIONS, CONVICTIONS }
export type { OutlookAction, Conviction, MarketSymbol }

/** 方向合法集（真源 = contracts MARKET_DIRECTIONS，含 pan_market） */
const VALID_DIRECTIONS: readonly string[] = MARKET_DIRECTIONS

/** 持仓穿透返回形态（getFundHoldings 缓存包装引入的命名类型，#11） */
export interface FundHoldingsResult {
  code: string
  name: string | null
  reportDate: string | null
  holdings: Array<{ code: string; name: string; ratioPct: number | null; price: number | null; changePct: number | null }>
}

export interface MarketSubscription {
  maxAmount: number
  /** 邮件接收人（§3 订阅配置 mail.to；空数组 = 不推送） */
  mail: { to: string[] }
  /** 默认源开关清单（source key 数组；directions[].quoteSources/newsSources 为方向级覆盖） */
  sources: string[]
  primarySource: string
  directions: Array<{
    key: string
    label: string
    benchmark: string
    /** 方向级总开关：false 时 runAll 跳过该方向（§7 run 缺省=全部 enabled 方向） */
    enabled: boolean
    /** 标的池（§7 定稿：对象数组含 type/watched；watchedFocus 校验白名单 = watched=true 的 code 派生） */
    symbols: MarketSymbol[]
    /** 行情/新闻源配置（原样透传给 pull 节点 sources） */
    quoteSources: unknown[]
    newsSources: unknown[]
  }>
}

/** 未配置时的渲染骨架（settings 页首见形态；标的池按 §7 示例预置，代码以接入核实为准，可随时增删） */
export const DEFAULT_SUBSCRIPTION: MarketSubscription = {
  maxAmount: MAX_AMOUNT,
  mail: { to: [] },
  sources: ['eastmoney', 'tencent', 'sina', 'fund', 'cls', 'wallstreetcn', 'jin10', 'sina7x24'],
  primarySource: 'eastmoney',
  directions: [
    {
      key: 'tech',
      label: '科技',
      benchmark: DIRECTION_BENCHMARKS.tech,
      enabled: true,
      symbols: [
        { code: '588000', name: '科创50ETF', type: 'etf', watched: true },
        { code: '513100', name: '纳指ETF', type: 'etf', watched: false }
      ],
      quoteSources: [],
      newsSources: []
    },
    {
      key: 'bond_dividend_lowvol',
      label: '国债&红利低波',
      benchmark: DIRECTION_BENCHMARKS.bond_dividend_lowvol,
      enabled: true,
      symbols: [
        { code: '512890', name: '红利低波ETF', type: 'etf', watched: true },
        { code: '511260', name: '十年国债ETF', type: 'etf', watched: false },
        { code: '171.CN10Y', name: '中国10年期国债收益率', type: 'rate', watched: false }
      ],
      quoteSources: [],
      newsSources: []
    }
  ]
}

/** 北京墙钟今天（YYYY-MM-DD） */
export const beijingToday = (): string => new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10)

/** 纯函数：金额档位收敛——非正数/非法 → null（无建议）；> 上限 → 3000；其余吸附最近档位（§10 档位输出） */
export const clampAmount = (n: unknown): number | null => {
  const v = Number(n)
  if (!Number.isFinite(v) || v <= 0) return null
  const top = AMOUNT_LADDER[AMOUNT_LADDER.length - 1]
  if (v >= top) return top
  let best: number = AMOUNT_LADDER[0]
  for (const step of AMOUNT_LADDER) {
    if (Math.abs(v - step) < Math.abs(v - best)) best = step
  }
  return best
}

/**
 * 纯函数：主源兜底校验（2026-11-19 审查 P3）——primarySource 必须 ∈ sources 启用清单，
 * 不在则回退首个启用源；清单全空时保持原值（含缺省 'eastmoney'），仅作展示标签无运行时行为。
 * 前端 settings 页 toggleSource 已有同口径处理，此处是后端兜底（API 直调/并行会话写库防线）。
 */
export const normalizePrimarySource = (value: { primarySource?: string; sources?: string[] }): string => {
  const sources = Array.isArray(value.sources) ? value.sources.filter(Boolean) : []
  const current = value.primarySource ?? 'eastmoney'
  if (!sources.length || sources.includes(current)) return current
  return sources[0]
}

/** 纯函数：方向命中判定——buy 看涨 / reduce 看跌 / hold 观望不判胜负（null） */
export const computeHit = (action: string, actualChangePct: number | null): boolean | null => {
  if (actualChangePct === null || !Number.isFinite(actualChangePct)) return null
  if (action === 'buy') return actualChangePct > 0
  if (action === 'reduce') return actualChangePct < 0
  return null
}

/** 纯函数：watchedFocus 硬校验——symbol 必须 ∈ 订阅 watched 清单（§8 模型注释） */
export const validateWatchedFocus = (watchedFocus: unknown, watchedSymbols: string[]): void => {
  if (watchedFocus === null || watchedFocus === undefined) return
  if (!Array.isArray(watchedFocus)) throw new BusinessError('watchedFocus 必须为数组（逐标的结论 [{symbol, conclusion}]）')
  const allowed = new Set(watchedSymbols)
  const invalid = watchedFocus
    .map((it: any) => String(it?.symbol ?? ''))
    .filter(s => s && !allowed.has(s))
  if (invalid.length) {
    throw new BusinessError(`watchedFocus 含订阅清单外的标的：${invalid.join('、')}（先在标的池加入 watched）`)
  }
}

export interface SaveRunResultsParams {
  direction: string
  slot: 'am' | 'pm'
  quotes: NormalizedQuote[]
  news?: NormalizedNews[]
  outlook?: {
    action: OutlookAction
    amountSuggestion?: number | null
    conviction: (typeof CONVICTIONS)[number]
    watchedFocus?: unknown
    reasons?: string | null
    newsRefs?: unknown
    riskNotes?: string | null
  }
  runId?: number | null
}

export default class MarketService {
  private readonly repo = new MarketRepository()
  private readonly cronConfigRepo = new CronConfigRepository()

  // ---------- 订阅配置 ----------

  async getSubscription(): Promise<MarketSubscription> {
    const value = await this.cronConfigRepo.getJson<MarketSubscription | null>(MARKET_SUBSCRIPTION_KEY, null)
    return value ?? DEFAULT_SUBSCRIPTION
  }

  /** 订阅配置写入（最小结构校验：方向齐、symbols 对象数组且 code 非空、maxAmount 收敛到档位上限内） */
  async setSubscription(value: MarketSubscription): Promise<void> {
    if (!value || !Array.isArray(value.directions) || value.directions.length === 0) {
      throw new BusinessError('订阅配置缺少 directions')
    }
    const maxAmount = clampAmount(value.maxAmount) ?? MAX_AMOUNT
    if (value.mail !== undefined && (!value.mail || !Array.isArray(value.mail.to))) {
      throw new BusinessError('mail.to 必须为字符串数组')
    }
    if (value.sources !== undefined && !Array.isArray(value.sources)) {
      throw new BusinessError('sources 必须为字符串数组')
    }
    for (const d of value.directions) {
      if (!d.key) throw new BusinessError('directions[].key 缺失')
      if (!Array.isArray(d.symbols)) throw new BusinessError(`directions[${d.key}].symbols 必须为数组`)
      for (const s of d.symbols) {
        if (!s?.code || typeof s.code !== 'string') {
          throw new BusinessError(`directions[${d.key}].symbols 含缺少 code 的标的`)
        }
      }
    }
    const normalized: MarketSubscription = {
      ...value,
      maxAmount,
      mail: value.mail ?? { to: [] },
      sources: value.sources ?? [],
      primarySource: normalizePrimarySource(value),
      directions: value.directions.map(d => ({ ...d, enabled: d.enabled !== false }))
    }
    await this.cronConfigRepo.setJson(MARKET_SUBSCRIPTION_KEY, normalized, '市场情报订阅配置')
  }

  // ---------- 落库 ----------

  /** 一轮运行结果落库（行情必存；新闻可选；研判可选——LLM 失败时仅存行情/新闻，不阻塞 §11 边界） */
  async saveRunResults(params: SaveRunResultsParams) {
    const { direction, slot } = params
    // 方向合法集 = contracts MARKET_DIRECTIONS 真源（2026-11-19 统一：pan_market 显式收录，
    // 其无基准锚属设计而非缺失——原「benchmark 缺失但放行 pan_market」的特判逻辑随之删除）
    if (!VALID_DIRECTIONS.includes(direction)) {
      throw new BusinessError(`未知方向：${direction}（已知：${VALID_DIRECTIONS.join('、')}）`)
    }
    if (slot !== 'am' && slot !== 'pm') throw new BusinessError(`slot 必须为 am|pm，收到：${slot}`)

    const quoteCount = await this.repo.upsertQuotes(params.quotes ?? [])
    const newsResult = params.news?.length ? await this.repo.upsertNews(params.news) : { saved: 0, newTitles: [] as string[] }
    const newsCount = newsResult.saved

    let outlookRow = null
    if (params.outlook) {
      const o = params.outlook
      if (!OUTLOOK_ACTIONS.includes(o.action)) {
        throw new BusinessError(`action 必须为 ${OUTLOOK_ACTIONS.join('|')}，收到：${o.action}`)
      }
      if (!CONVICTIONS.includes(o.conviction)) {
        throw new BusinessError(`conviction 必须为 ${CONVICTIONS.join('|')}，收到：${o.conviction}`)
      }
      const watchedSymbols = await this.getWatchedSymbols(direction)
      validateWatchedFocus(o.watchedFocus, watchedSymbols)
      outlookRow = await this.repo.saveOutlook({
        tradeDate: beijingToday(),
        direction,
        slot,
        benchmarkSymbol: DIRECTION_BENCHMARKS[direction],
        runId: params.runId ?? null,
        action: o.action,
        amountSuggestion: clampAmount(o.amountSuggestion),
        conviction: o.conviction,
        watchedFocus: o.watchedFocus ?? null,
        reasons: o.reasons ?? null,
        newsRefs: o.newsRefs ?? null,
        riskNotes: o.riskNotes ?? null
      })
    }
    return { quoteCount, newsCount, newsNewTitles: newsResult.newTitles, outlook: outlookRow }
  }

  /**
   * watchedFocus 校验白名单。2026-11-10 起 prompt 的关注清单是**全方向并集**
   * （marketWatchedHoldings 节点输出 watchedText，移动端关注的全局语义——用户关注了
   * 红利低波 ETF 就要在科技研判邮件里也看到它的重点结论），故白名单同步放宽为并集。
   */
  private async getWatchedSymbols(direction: string): Promise<string[]> {
    void direction
    const sub = await this.getSubscription()
    return sub.directions.flatMap(d => (d.symbols ?? []).filter(s => s?.watched).map(s => String(s.code)))
  }

  // ---------- 事件影响（时间轴） ----------

  /** 事件影响分页（时间轴数据，日期/级别/方向筛选） */
  async paginateEventImpacts(
    options: { current: number; size: number },
    filters: { tradeDate?: string; impact?: string; direction?: string; start?: string; end?: string; symbol?: string }
  ) {
    // B2 标的维度：JSON 数组过滤走 JS 层（近 90 天 + 内存分页），与 SQL 分页两路互斥
    if (filters.symbol) {
      const { rows, total } = await this.repo.listEventImpactsBySymbol(filters.symbol, options)
      return { rows, count: total }
    }
    return this.repo.paginateEventImpacts(options, filters)
  }

  /** 事件影响周期聚合（日/周/月/季/年，需求 §4.1） */
  async summarizeEventImpacts(
    granularity: 'day' | 'week' | 'month' | 'quarter' | 'year',
    opts: { before?: string; limit?: number }
  ) {
    return this.repo.summarizeEventImpacts(granularity, opts)
  }

  /**
   * 事件详情（详情弹窗 2026-11-16，.docs/11-16/事件详情弹窗需求.md §6）
   * 全行 + events 标题精确 IN 联 market_news 原文（实测联率约 50%，匹配不到 = [] 空态）。
   * id 不存在返回 null（控制器转 404 契约）。
   */
  async getEventImpactDetail(id: number) {
    const impact = await this.repo.findEventImpactById(id)
    if (!impact) return null
    const row = impact.toJSON() as any as Record<string, unknown>
    const rawEvents = Array.isArray(row.events) ? row.events : []
    const titles = [...new Set(rawEvents.map(e => String(e)))]
    const news = await this.repo.findNewsByTitles(titles)
    return { impact: row, news: news.map(n => n.toJSON()) }
  }

  // ---------- 命中回填 ----------

  /**
   * 回填（16:30 job 调用）：am 行取当日基准快照、pm 行取历史日期基准快照（次日照到）。
   * 基准快照缺失（当日 9 点轮全源失败等）→ skipped 计数，不写错值（§9.4）。
   * dryRun：只统计待回填数量，不写库（诊断用）。
   */
  async backfillOutcomes(opts?: { dryRun?: boolean }): Promise<{ filled: number; skipped: number; details: string[] }> {
    const today = beijingToday()
    const dueRows = await this.repo.findBackfillDue(today)
    if (opts?.dryRun) {
      return { filled: 0, skipped: 0, details: [`dryRun：待回填 ${dueRows.length} 条（am 当日 / pm 历史日期）`] }
    }
    let filled = 0
    let skipped = 0
    const details: string[] = []
    for (const row of dueRows) {
      const r: any = row
      const benchmark = DIRECTION_BENCHMARKS[r.direction] ?? r.benchmarkSymbol
      const quote = await this.repo.findBenchmarkQuote(r.tradeDate, r.direction, benchmark)
      const actual = quote ? Number((quote as any).changePct) : NaN
      if (!quote || !Number.isFinite(actual)) {
        skipped += 1
        details.push(`${r.direction}/${r.slot}/${r.tradeDate}: 基准快照缺失，跳过`)
        continue
      }
      const hit = computeHit(r.action, actual)
      await this.repo.setBackfill(r.id, actual, hit)
      filled += 1
      details.push(`${r.direction}/${r.slot}/${r.tradeDate}: actual=${actual}% hit=${hit}`)
    }
    return { filled, skipped, details }
  }

  /**
   * 事件后验回填（2026-11-11 B1，16:30 job 与研判回填同轮执行）
   * 每档独立判空补填：T+N 交易日已到达且该列为 null → 查 targetsSnapshot 标的当日均值涨跌写入。
   * targetsSnapshot 空（targets 无 6 位代码）→ 各档存 []（明确「无关联标的」而非 null 悬置）。
   * 口径声明：复盘归因非因果证明，仅展示层消费，不喂回任何 LLM prompt
   * （2026-11-16 修订：历史判定与 T+1 客观结果可喂回做连续性——getRecentImpactsContext，
   * 见 .docs/11-16/事件判定连续性注入实施记录.md；「不喂回」仍限定于本方法的归因语义）。
   */
  async backfillEventFollowups(opts?: { dryRun?: boolean }): Promise<{ filled: number; details: string[] }> {
    const due = await this.repo.findFollowupDue()
    if (!due.length) return { filled: 0, details: [] }
    // 交易日历一次查全（升序日期串），行内二分比对——174 行 × 3 次逐行 DISTINCT 在远程库要 1 分钟+（实测坑）
    const calendar = await this.repo.findTradingCalendar()
    const after = (tradeDate: string, n: number): string | null => {
      const start = calendar.findIndex(d => d > tradeDate)
      if (start < 0 || calendar.length - start < n) return null
      return calendar[start + n - 1]
    }
    const details: string[] = []
    let filled = 0
    for (const row of due) {
      const r: any = row
      const tradeDate = String(r.tradeDate).slice(0, 10)
      const snapshotSymbols: string[] = Array.isArray(r.targetsSnapshot)
        ? (r.targetsSnapshot as any[]).map(s => String(s.symbol)).filter(Boolean)
        : []
      // 各档日期：tradeDate 之后第 N 个交易日（不足 N 个 = 未到期，整行暂缓——followFilledAt 保持 null）
      const dayAt: Record<number, string | null> = { 1: null, 3: null, 5: null }
      let matured = true
      for (const n of [1, 3, 5]) {
        dayAt[n] = after(tradeDate, n)
        if (!dayAt[n]) matured = false
      }
      if (!matured) continue
      const patch: { followT1?: unknown; followT3?: unknown; followT5?: unknown; hitLevel?: string | null } = {}
      for (const n of [1, 3, 5]) {
        const list = snapshotSymbols.length ? await this.repo.findSymbolsChangeOn(snapshotSymbols, dayAt[n] as string) : []
        patch[`followT${n}` as const] = list
      }
      // T2-10 幅度命中分档：T+1 快照涨跌均值 vs 判定方向（strong≥1% / normal≥0.3% / weak 同向<0.3% / miss 反向）
      const t1 = (patch.followT1 as Array<{ changePct?: number | string | null }>) ?? []
      const pctList = t1.map(x => (x.changePct === null || x.changePct === undefined ? null : Number(x.changePct))).filter((v): v is number => v !== null && Number.isFinite(v))
      if (pctList.length && r.direction !== '中性') {
        const avg = pctList.reduce((a, b) => a + b, 0) / pctList.length
        const bullish = r.direction === '利好'
        const aligned = bullish ? avg > 0 : avg < 0
        const abs = Math.abs(avg)
        patch.hitLevel = !aligned ? 'miss' : abs >= 1 ? 'strong' : abs >= 0.3 ? 'normal' : 'weak'
      } else {
        patch.hitLevel = pctList.length ? 'flat' : null
      }
      if (!opts?.dryRun) await this.repo.setEventFollowups(r.id, patch)
      filled += 1
      details.push(`event#${r.id}(${tradeDate}): T1=${dayAt[1]} T3=${dayAt[3]} T5=${dayAt[5]} 标的 ${snapshotSymbols.length} 只`)
    }
    return { filled, details }
  }

  /** C2：昨日已回填研判行（研判邮件「昨日复盘」板块数据源；昨日无回填数据返回空数组） */
  async yesterdayOutlookRecap() {
    // 北京昨日 = today -1（ISO 日期串层面回退一天，跨月/跨年安全）
    const t = beijingToday()
    const d = new Date(`${t}T00:00:00+08:00`)
    d.setUTCDate(d.getUTCDate() - 1)
    const yesterday = d.toISOString().slice(0, 10)
    const rows = await this.repo.findBackfilledByTradeDate(yesterday)
    return rows.map((r: any) => ({
      direction: r.direction,
      slot: r.slot,
      action: r.action,
      conviction: r.conviction,
      actualChangePct: r.actualChangePct === null ? null : Number(r.actualChangePct),
      hit: r.hit === null || r.hit === undefined ? null : Boolean(r.hit)
    }))
  }

  // ---------- 标的区间涨跌统计（2026-11-11 悬浮窗需求） ----------

  /** 区间定义：bars = 回溯交易 K 线根数（近一年≈250，近三年≈750） */
  private static readonly RANGES: Array<{ key: string; label: string; bars: number }> = [
    { key: '1w', label: '近一周', bars: 5 },
    { key: '1m', label: '近一月', bars: 20 },
    { key: '3m', label: '近三月', bars: 60 },
    { key: '6m', label: '近六月', bars: 120 },
    { key: '1y', label: '近一年', bars: 250 },
    { key: '3y', label: '近三年', bars: 750 }
  ]

  /** 进程缓存（当日有效：收盘定格，跨日自然失效；key=code 避免每次请求先读远程库解析 secid）+ in-flight 去重 */
  private historyCache = new Map<string, { stats: any; cachedDate: string }>()
  private historyInflight = new Map<string, Promise<any>>()

  /** 持仓穿透缓存（static 级：节点每轮 new 实例也要命中；#11） */
  private static readonly HOLDINGS_TTL_MS = 6 * 3600 * 1000
  private static holdingsCache = new Map<string, { data: FundHoldingsResult; cachedAt: number }>()
  private static holdingsInflight = new Map<string, Promise<FundHoldingsResult>>()

  /**
   * 标的区间涨跌统计（悬浮窗数据源）
   * 东财日 K 全历史一次拉取（lmt=1200 覆盖约 5 年）→ 纯函数聚合 7 档区间首末收盘价涨跌幅。
   * 数据不足区间 sufficient=false（新上市 ETF），禁止兜底默认值。
   * 顺序：缓存/去重在最前（命中零 DB/零网络），secid 解析仅 miss 时执行。
   */
  async getSymbolHistoryStats(code: string) {
    const today = beijingToday()
    const cached = this.historyCache.get(code)
    if (cached && cached.cachedDate === today) return cached.stats
    // 过期条目顺手删除（2026-11-19 审查 P3：原只比较不删除，跨日后旧条目滞留
    // 进程内缓慢增长——标的池常年换血时只增不减）
    if (cached) this.historyCache.delete(code)
    const inflight = this.historyInflight.get(code)
    if (inflight) return inflight

    const task = (async () => {
      const secid = await this.resolveEastmoneySecid(code)
      const body = await fetchEmKline(secid, 1200)
      const bars = parseEmKline(body, { direction: 'pan_market' })
      // klines 接口返回时间升序；不足 2 根无法计算任何区间
      if (bars.length < 2) throw new BusinessError(`标的历史行情不足（${code}：${bars.length} 根）`)
      const last = bars[bars.length - 1]
      const latest = { date: last.tradeDate, close: last.close }
      const ranges = MarketService.RANGES.map(r => {
        if (bars.length <= r.bars) return { key: r.key, label: r.label, sufficient: false }
        const first = bars[bars.length - 1 - r.bars]
        const pct = first.close && last.close ? Math.round(((last.close - first.close) / first.close) * 1e4) / 100 : null
        return {
          key: r.key,
          label: r.label,
          sufficient: true,
          startDate: first.tradeDate,
          endDate: last.tradeDate,
          changePct: pct
        }
      })
      // all = 上市首日 → 最新（bars 全量；lmt=1200 截断时注明）
      const allFirst = bars[0]
      const allPct = allFirst.close && last.close ? Math.round(((last.close - allFirst.close) / allFirst.close) * 1e4) / 100 : null
      const allTruncated = bars.length >= 1200
      // sparkline 序列：近一年日线收盘（不足一年取全部；前端 SVG polyline 归一化）
      const series = bars.slice(-250).map(b => ({ date: b.tradeDate, close: b.close }))
      const stats = {
        symbol: code,
        secid,
        name: String((bars[0] as any).symbolName ?? code),
        latest,
        series,
        ranges: [
          ...ranges,
          {
            key: 'all',
            label: allTruncated ? '近约五年' : '创立以来',
            sufficient: true,
            startDate: allFirst.tradeDate,
            endDate: last.tradeDate,
            changePct: allPct
          }
        ]
      }
      this.historyCache.set(code, { stats, cachedDate: today })
      return stats
    })().finally(() => this.historyInflight.delete(code))

    this.historyInflight.set(code, task)
    return task
  }

  /**
   * code → 东财 secid（悬浮窗/历史接口共用）：
   * ① 指数形态（含 .）原样；② 订阅配置 quoteSources.eastmoney.secids 反查；③ 代码首位规则（6/5→1. 沪，其余→0. 深）
   */
  private async resolveEastmoneySecid(code: string): Promise<string> {
    if (code.includes('.')) return code
    const sub = await this.getSubscription()
    for (const d of sub.directions) {
      for (const raw of d.quoteSources ?? []) {
        // quoteSources 元素为 unknown（KV JSON），契约形状 = { source, secids }（写入侧订阅配置）
        const src = raw as { source?: string; secids?: string[] }
        if (src?.source !== 'eastmoney') continue
        const hit = (src.secids ?? []).find((s: string) => s.endsWith(code))
        if (hit) return hit
      }
    }
    return /^[65]/.test(code) ? `1.${code}` : `0.${code}`
  }

  // ---------- 手动触发 ----------

  /** 手动跑一轮：订阅配置 → pull 节点直跑 → 落库（研判不由 runOnce 产出，走画布工作流） */
  async runOnce(direction: string, slot: 'am' | 'pm', runId?: number | null) {
    // 2026-11-19 统一口径：与 saveRunResults 同用 contracts MARKET_DIRECTIONS 真源
    // （原处硬拒 pan_market 与 saveRunResults 放行的矛盾已修正——pan_market 可手动触发行情采集）
    if (!VALID_DIRECTIONS.includes(direction)) throw new BusinessError(`未知方向：${direction}（已知：${VALID_DIRECTIONS.join('、')}）`)
    const sub = await this.getSubscription()
    const dir = sub.directions.find(d => d.key === direction)
    if (!dir) throw new BusinessError(`订阅配置缺少方向：${direction}`)
    if (dir.enabled === false) throw new BusinessError(`方向 ${direction} 已在设置页停用`)
    if (!Array.isArray(dir.quoteSources) || dir.quoteSources.length === 0) {
      throw new BusinessError(`订阅配置缺少 ${direction} 的行情源定义（先在设置页补齐）`)
    }
    const signal = new AbortController().signal
    const makeCtx = (config: Record<string, any>) => ({ config, vars: {}, signal, nodeId: 'manual', nodeName: '手动触发' } as any)
    const pullOut = await marketPullNode.run(
      makeCtx({ direction, sources: JSON.stringify(dir.quoteSources), concurrency: 2 })
    )
    let news: NormalizedNews[] = []
    let newsSourceStatus: Record<string, string> = {}
    if (Array.isArray(dir.newsSources) && dir.newsSources.length > 0) {
      const newsOut = await newsPullNode.run(
        makeCtx({ direction, sources: JSON.stringify(dir.newsSources), concurrency: 3 })
      )
      news = newsOut.news as NormalizedNews[]
      newsSourceStatus = newsOut.sourceStatus as Record<string, string>
    }
    const saved = await this.saveRunResults({
      direction,
      slot,
      quotes: pullOut.quotes as NormalizedQuote[],
      news,
      runId: runId ?? null
    })
    return { ...saved, sourceStatus: pullOut.sourceStatus, newsSourceStatus }
  }

  /** 手动触发全部已配置方向（§7 POST /api/market/run 缺省语义=全部 enabled 方向）；单方向失败不中断其余（§11 边界） */
  async runAll(slot: 'am' | 'pm', runId?: number | null) {
    const sub = await this.getSubscription()
    const results: Array<{ direction: string; ok: boolean; detail: any }> = []
    for (const dir of sub.directions) {
      if (dir.enabled === false) continue
      try {
        const out = await this.runOnce(dir.key, slot, runId)
        results.push({ direction: dir.key, ok: true, detail: out })
      } catch (e) {
        results.push({ direction: dir.key, ok: false, detail: { error: e instanceof Error ? e.message : String(e) } })
      }
    }
    return { slot, results }
  }

  // ---------- 查询面（controller 出口；DECIMAL 字符串统一 Number 归一，模型注释口径） ----------

  private static normalizeNumericRows(rows: any[], fields: string[]): any[] {
    return rows.map(r => {
      for (const f of fields) {
        if (r[f] !== null && r[f] !== undefined) r[f] = Number(r[f])
      }
      return r
    })
  }

  async listQuotes(filters: {
    direction?: string
    symbol?: string
    source?: string
    dateFrom?: string
    dateTo?: string
    current?: number
    size?: number
  }) {
    const current = Math.max(1, Math.floor(Number(filters.current) || 1))
    const size = Math.min(200, Math.max(1, Math.floor(Number(filters.size) || 50)))
    const { count, rows } = await this.repo.paginateQuotes({ current, size }, filters)
    return {
      records: MarketService.normalizeNumericRows(rows as any[], [
        'open', 'high', 'low', 'close', 'prevClose', 'changePct', 'volume', 'turnover'
      ]),
      total: count,
      current,
      size
    }
  }

  /** 新闻列表：direction 可选（#2b 缺省=全局，见 controller 注释）；source 等值筛选 */
  async listNews(direction: string | undefined, current = 1, size = 50, source?: string) {
    const cur = Math.max(1, Math.floor(Number(current) || 1))
    const sz = Math.min(200, Math.max(1, Math.floor(Number(size) || 50)))
    const { count, rows } = await this.repo.paginateNews({ current: cur, size: sz }, direction, source)
    return { records: rows, total: count, current: cur, size: sz }
  }

  async listOutlooks(direction?: string, current = 1, size = 20) {
    const cur = Math.max(1, Math.floor(Number(current) || 1))
    const sz = Math.min(100, Math.max(1, Math.floor(Number(size) || 20)))
    const { count, rows } = await this.repo.paginateOutlooks({ current: cur, size: sz }, direction)
    return {
      records: MarketService.normalizeNumericRows(rows as any[], ['amountSuggestion', 'actualChangePct']),
      total: count,
      current: cur,
      size: sz
    }
  }

  /** 命中率分桶（T0-4：action×conviction×direction + 随机基准对照） */
  async hitBuckets(direction: string) {
    return this.repo.hitStatsByBucket(direction)
  }

  /** 命中总览：聚合 + 近 N 天逐轮时间线（HitCurve 图数据，§6） */
  async hitOverview(direction: string, days = 60) {
    const summary = await this.repo.hitStats(direction)
    // 2026-11-16 审查修复 #7：原「size=days*2 分页取回再 JS 过滤」在行数超限时
    // 静默截断（单方向每天 am+pm + 周末行，60 天可产 240 行 > 120），曲线实际
    // 只覆盖约 30 天且无提示——改为 SQL 层按 tradeDate 过滤，行量全量返回。
    const since = new Date(Date.now() + 8 * 3600 * 1000 - days * 86400 * 1000).toISOString().slice(0, 10)
    const rows = await this.repo.listOutlooksSince(direction, since)
    const timeline = (rows as any[]).map(r => ({
      tradeDate: r.tradeDate,
      slot: r.slot,
      action: r.action,
      conviction: r.conviction,
      amountSuggestion: r.amountSuggestion === null ? null : Number(r.amountSuggestion),
      actualChangePct: r.actualChangePct === null ? null : Number(r.actualChangePct),
      hit: r.hit
    }))
    return { summary, timeline }
  }

  // ---------- 基金持仓穿透（2026-11-10 移动端加关注需求） ----------

  /**
   * 基金前十大持仓 + 持仓股当日行情（季报披露口径，天天基金 f10，后端代发——公司网不可直连外网）。
   * 数据滞后性：季报披露（最迟季度结束后 15 个工作日），权重与最新实盘有偏差，研判参考用。
   * 解析口径：FundArchivesDatas.aspx 返回 apidata={content:"<table..."}，正则按 tr 拆行抽
   * 代码（首个 6 位数字链接）/名称（tol 单元格）/占净值比（带 % 的 tor 单元格）——结构漂移即报错不静默。
   * 缓存（2026-11-16 审查修复 #11）：6h TTL + in-flight 去重，static 级共享——
   * marketWatchedHoldings 每轮 new MarketService()，实例级缓存对节点无效；
   * 季报数据季度才变，缓存同时省掉节点每轮 10-40s 串行外网与天天基金风控压力。
   */
  async getFundHoldings(code: string): Promise<FundHoldingsResult> {
    if (!/^\d{6}$/.test(code)) throw new BusinessError(`基金代码不合法：${code}`)
    const hit = MarketService.holdingsCache.get(code)
    if (hit && Date.now() - hit.cachedAt < MarketService.HOLDINGS_TTL_MS) return hit.data
    const inflight = MarketService.holdingsInflight.get(code)
    if (inflight) return inflight
    const task = this.fetchFundHoldingsUncached(code)
      .then(data => {
        MarketService.holdingsCache.set(code, { data, cachedAt: Date.now() })
        return data
      })
      .finally(() => MarketService.holdingsInflight.delete(code))
    MarketService.holdingsInflight.set(code, task)
    return task
  }

  /** 未加缓存的真实抓取（getFundHoldings 缓存包装层调用） */
  private async fetchFundHoldingsUncached(code: string): Promise<FundHoldingsResult> {
    const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36'
    const res = await fetch(`https://fundf10.eastmoney.com/FundArchivesDatas.aspx?type=jjcc&code=${code}&topline=10`, {
      headers: { 'User-Agent': UA, Referer: `https://fundf10.eastmoney.com/ccmx_${code}.html` },
      signal: AbortSignal.timeout(20000)
    })
    if (!res.ok) throw new BusinessError(`天天基金持仓接口 HTTP ${res.status}`)
    const text = await res.text()

    const fundName = text.match(/title='([^']+)'[\s\S]*?href='http:\/\/fund\.eastmoney\.com/)?.[1] ?? null
    const quarterM = text.match(/(\d{4})年(\d{1,2})季度股票投资明细/)
    const reportDate = quarterM ? `${quarterM[1]}Q${quarterM[2]}` : null
    // f10 可能返回多个报告期段落（最新在前）——无捕获组 split 后取第一段内容，防跨季度重复
    const parts = text.split(/\d{4}年\d{1,2}季度股票投资明细/)
    const parseText = parts.length >= 2 ? parts[1] : text

    const trs = parseText.match(/<tr[^>]*>[\s\S]*?<\/tr>/g) ?? []
    const strip = (html: string) => html.replace(/<[^>]+>/g, '').trim()
    const holdings: Array<{ code: string; name: string; ratioPct: number | null }> = []
    for (const tr of trs) {
      const codeM = tr.match(/<a[^>]*>(\d{6})<\/a>/)
      if (!codeM) continue
      const nameM = tr.match(/class='tol'><a[^>]*>([^<]+)<\/a>/)
      const ratioM = tr.match(/class='tor'>([\d.]+%)/)
      if (!nameM) continue
      holdings.push({
        code: codeM[1],
        name: strip(nameM[1]),
        ratioPct: ratioM ? Number(ratioM[1].replace('%', '')) : null
      })
    }
    if (!holdings.length) throw new BusinessError(`基金 ${code} 持仓解析为空（接口结构可能漂移）`)

    // 持仓股当日行情（腾讯批量，前缀：6 开头 sh、0/3 开头 sz）
    const toPrefix = (c: string) => (c[0] === '6' ? 'sh' : 'sz')
    const quotes = parseTencentText(await fetchTencentQuotes(holdings.map(h => toPrefix(h.code) + h.code)), {
      direction: 'fund_holdings'
    })
    const quoteByCode = new Map(quotes.map(q => [q.symbol, q]))

    return {
      code,
      name: fundName,
      reportDate,
      holdings: holdings.map(h => {
        const q = quoteByCode.get(h.code)
        return {
          code: h.code,
          name: h.name,
          ratioPct: h.ratioPct,
          price: q?.close ?? null,
          changePct: q?.changePct ?? null
        }
      })
    }
  }
}
