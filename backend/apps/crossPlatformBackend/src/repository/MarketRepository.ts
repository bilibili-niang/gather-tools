/**
 * 市场情报 Repository（市场情报自动化 Workflow，需求 §8 / 附录 C.5）
 *
 * 幂等口径（跟随仓内惯例：无 Model.upsert，改用唯一键 + bulkCreate updateOnDuplicate / find-then-write）：
 * - quotes：uk (tradeDate,direction,symbol,source)，ON DUPLICATE KEY UPDATE 重跑覆盖
 * - news：按 (source,title) 先查后写（绕开 publishedAt NULL 使唯一索引失效的坑），存在则只在跨源确认时补标
 * - outlook：uk (tradeDate,direction,slot)，更新仅覆盖研判字段，回填字段（actualChangePct/hit）永不覆写
 */
import { Op, Sequelize } from 'sequelize'
import { BaseRepository } from './BaseRepository'
import MarketQuoteDaily from '@/schema/market/MarketQuoteDaily'
import MarketNews from '@/schema/market/MarketNews'
import MarketOutlook from '@/schema/market/MarketOutlook'
import MarketEventImpact from '@/schema/market/MarketEventImpact'
import MarketGoldQuote from '@/schema/market/MarketGoldQuote'
import MarketGoldQuoteIntraday from '@/schema/market/MarketGoldQuoteIntraday'
import MarketGoldAlert from '@/schema/market/MarketGoldAlert'
import type { NormalizedNews, NormalizedQuote } from '@/service/Workflow/utils/marketParsers/normalize'

export interface OutlookSavePayload {
  tradeDate: string
  direction: string
  slot: string
  benchmarkSymbol: string
  runId?: number | null
  action: string
  amountSuggestion: number | null
  conviction: string
  watchedFocus: unknown
  reasons: string | null
  newsRefs: unknown
  riskNotes: string | null
}

export default class MarketRepository extends BaseRepository<MarketQuoteDaily> {
  constructor() {
    super(MarketQuoteDaily)
  }

  /** 行情批量入库（uk 幂等，重跑覆盖；tradeDate 缺失的行直接丢弃——无日期无法归位） */
  async upsertQuotes(quotes: NormalizedQuote[]): Promise<number> {
    const rows = quotes.filter(q => /^\d{4}-\d{2}-\d{2}$/.test(q.tradeDate))
    if (!rows.length) return 0
    await MarketQuoteDaily.bulkCreate(
      rows.map(q => ({
        tradeDate: q.tradeDate,
        direction: q.direction,
        symbol: q.symbol,
        symbolName: q.symbolName,
        source: q.source,
        open: q.open,
        high: q.high,
        low: q.low,
        close: q.close,
        prevClose: q.prevClose,
        changePct: q.changePct,
        volume: q.volume,
        turnover: q.turnover,
        extra: q.extra
      })) as any,
      { updateOnDuplicate: ['symbolName', 'open', 'high', 'low', 'close', 'prevClose', 'changePct', 'volume', 'turnover', 'extra'] }
    )
    return rows.length
  }

  /**
   * 新闻入库：同源同题（source+title）视为同条 —— 存在则仅当本次带 multiSourceConfirmed 且旧值未标时补标；
   * publishedAt 缺失时以抓取时刻兜底（extra.timeIsFetchTime 标记），保证唯一键语义完整。
   *
   * 并发口径：两个方向工作流 09:00/21:00 同刻触发（新闻源为全市场源，两方向采到的新闻高度同题），
   * findOne 与 create 之间存在 REPEATABLE READ 快照读窗口——对方事务未提交时查不到、create 撞
   * uk_news_source_title_published（2026-11-10 实测爆发）。uk 冲突即「该新闻已存在」的确定性信号，
   * 与 findOne 命中分支同样跳过，属幂等语义的显式实现。
   */
  async upsertNews(items: NormalizedNews[]): Promise<{ saved: number; newTitles: string[] }> {
    let saved = 0
    const newTitles: string[] = []
    for (const n of items) {
      if (!n.title) continue
      const publishedAt = n.publishedAt ?? new Date()
      const confirmed = n.extra?.multiSourceConfirmed === true
      const existing = await MarketNews.findOne({ where: { source: n.source, title: n.title } as any })
      if (existing) {
        if (confirmed && !(existing as any).multiSourceConfirmed) {
          await MarketNews.update({ multiSourceConfirmed: true }, { where: { id: (existing as any).id } })
        }
        continue
      }
      try {
        await MarketNews.create({
          direction: n.direction,
          source: n.source,
          title: n.title,
          summary: n.summary,
          url: n.url,
          publishedAt,
          multiSourceConfirmed: confirmed,
          extra: n.publishedAt ? { ...n.extra } : { ...n.extra, timeIsFetchTime: true }
        } as any)
        saved += 1
        // 新建（真·增量事件）清单——盘中事件关联分析靠它判「本轮新发生的事」
        newTitles.push(n.title)
      } catch (e) {
        if ((e as any)?.name === 'SequelizeUniqueConstraintError') continue
        throw e
      }
    }
    return { saved, newTitles }
  }

  /** 研判落库（uk 幂等；重跑仅覆盖研判字段，回填字段永不覆写） */
  async saveOutlook(payload: OutlookSavePayload) {
    const existing = await MarketOutlook.findOne({
      where: { tradeDate: payload.tradeDate, direction: payload.direction, slot: payload.slot } as any
    })
    if (existing) {
      await MarketOutlook.update(
        {
          benchmarkSymbol: payload.benchmarkSymbol,
          runId: payload.runId ?? null,
          action: payload.action,
          amountSuggestion: payload.amountSuggestion,
          conviction: payload.conviction,
          watchedFocus: payload.watchedFocus as any,
          reasons: payload.reasons,
          newsRefs: payload.newsRefs as any,
          riskNotes: payload.riskNotes
        },
        { where: { id: (existing as any).id } }
      )
      return MarketOutlook.findByPk((existing as any).id)
    }
    return MarketOutlook.create(payload as any)
  }

  /** 命中基准行情（回填依据：当日 am 用当日快照；pm 用次日照到的当日快照）。
   * symbol 形态归一：DIRECTION_BENCHMARKS 存 secid 请求形态（1.000688 / 2.H30269），
   * 解析层落库是 API 响应的裸代码（000688 / H30269）——两种形态都命中
   * （2026-11-11 修复：形态不一致导致回填两天 0 命中，11-10 双 skipped 实锤）。
   * 2026-11-30 新增 ETF fallback：原基准（指数）行情缺失时，回退到同方向当日任一 ETF/个股行情
   * （实锤 bond_dividend_lowvol 基准 H30269 因 eastmoney 源停采，tencent/sina ETF 仍正常更新） */
  async findBenchmarkQuote(tradeDate: string, direction: string, benchmarkSymbol: string) {
    const dotAt = benchmarkSymbol.indexOf('.')
    const bare = dotAt > 0 ? benchmarkSymbol.slice(dotAt + 1) : benchmarkSymbol
    // 两形态必须按固定顺序逐个查，不能 IN + 无 ORDER BY：同日两形态并存时 findOne 返回行
    // 非确定，回填值会随机在两形态间跳（2026-11-13 backfillOutcomes 实测 -2.36 ↔ 1.01）。
    // 序 = 配置声明的 secid 形态优先、裸代码兜底——配置值是基准的权威写法。
    const candidates = dotAt > 0 ? [benchmarkSymbol, bare] : [benchmarkSymbol]
    for (const symbol of candidates) {
      const row = await MarketQuoteDaily.findOne({ where: { tradeDate, direction, symbol } as any })
      if (row) return row
    }
    // ETF fallback：指数行情缺失 → 同方向当日非基准 symbol（ETF/个股）任一行情兜底
    // （实锤 2026-11-20 起 eastmoney 对 bond_dividend_lowvol 2.H30269 停采，
    // tencent/sina 的 512890/511260 ETF 仍正常；tech 方向 000688 多源兜底从未触发本 fallback）
    const fallback = await MarketQuoteDaily.findOne({
      where: { tradeDate, direction, symbol: { [Op.ne]: bare } } as any,
      order: [['updatedAt', 'DESC']]
    })
    return fallback
  }

  /** 待回填研判：am 当日起（含历史补回）、pm 次日起（tradeDate < 今天），且 actual 尚未写入。
   * am 原为 tradeDate = today——当日轮未跑/基准缺失即永久 pending（11-10 tech/am 实锤发作），
   * 放宽为 <= 与 pm 同为历史全量兜底；幂等由 actualChangePct IS NULL 保证（已回填不进 due） */
  async findBackfillDue(today: string) {
    return MarketOutlook.findAll({
      where: {
        actualChangePct: { [Op.is]: null } as any,
        [Op.or]: [{ slot: 'am', tradeDate: { [Op.lte]: today } }, { slot: 'pm', tradeDate: { [Op.lt]: today } }]
      } as any
    })
  }

  /** 指定交易日已回填的研判行（C2 昨日复盘板块数据源） */
  async findBackfilledByTradeDate(tradeDate: string) {
    return MarketOutlook.findAll({
      where: { tradeDate, actualChangePct: { [Op.not]: null } } as any,
      order: [['direction', 'ASC'], ['slot', 'ASC']]
    })
  }

  /** 回填写入（仅 actual/hit 两列） */
  async setBackfill(id: number, actualChangePct: number, hit: boolean | null) {
    await MarketOutlook.update({ actualChangePct, hit }, { where: { id } })
  }

  /** 行情列表（按方向 + 日期段；DECIMAL 出口 Number 归一由 service 层做） */
  async listQuotes(direction: string, startDate: string, endDate: string) {
    return MarketQuoteDaily.findAll({
      where: { direction, tradeDate: { [Op.between]: [startDate, endDate] } } as any,
      order: [['tradeDate', 'DESC'], ['symbol', 'ASC']],
      raw: true
    })
  }

  /** 行情分页（方向/标的/源/日期段可选过滤；DECIMAL 出口归一在 service 层） */
  async paginateQuotes(
    options: { current: number; size: number },
    filters: { direction?: string; symbol?: string; source?: string; dateFrom?: string; dateTo?: string }
  ) {
    const where: any = {}
    if (filters.direction) where.direction = filters.direction
    if (filters.symbol) where.symbol = filters.symbol
    if (filters.source) where.source = filters.source
    if (filters.dateFrom || filters.dateTo) {
      where.tradeDate = {}
      if (filters.dateFrom) where.tradeDate[Op.gte] = filters.dateFrom
      if (filters.dateTo) where.tradeDate[Op.lte] = filters.dateTo
    }
    return MarketQuoteDaily.findAndCountAll({
      where,
      order: [['tradeDate', 'DESC'], ['symbol', 'ASC'], ['source', 'ASC']],
      limit: options.size,
      offset: (options.current - 1) * options.size
    })
  }

  /** 研判列表（分页） */
  async paginateOutlooks(options: { current: number; size: number }, direction?: string) {
    return MarketOutlook.findAndCountAll({
      where: direction ? { direction } : ({} as any),
      order: [['tradeDate', 'DESC'], ['slot', 'DESC']],
      limit: options.size,
      offset: (options.current - 1) * options.size
    })
  }

  /** 指定方向自 since（含）起的研判行（hitOverview 时间线；SQL 层过滤防分页静默截断 #7） */
  async listOutlooksSince(direction: string, since: string) {
    return MarketOutlook.findAll({
      where: { direction, tradeDate: { [Op.gte]: since } } as any,
      order: [['tradeDate', 'DESC'], ['slot', 'DESC']],
      raw: true
    })
  }

  // ---------- 事件影响（2026-11-10 盘中事件关联分析需求） ----------

  /** 事件影响批量落库（marketEventAnalysis 节点每轮写入） */
  async saveEventImpacts(
    rows: Array<{
      tradeDate: string
      analyzedAt: Date
      impact: string
      direction: string
      targets: unknown
      events: unknown
      targetsSnapshot: unknown
      analysis: string | null
      promptVersion: string | null
      sourceRunId: number | null
    }>
  ): Promise<number> {
    if (!rows.length) return 0
    await MarketEventImpact.bulkCreate(rows as any)
    return rows.length
  }

  /**
   * 事件演化合并（T1-7）：跟进报道不另起一行，把新标题并入既有事件行。
   * events 并集去重、analysis 以「；跟进：」追加时间线、analyzedAt/promptVersion 刷新。
   */
  async mergeEventImpact(
    id: number,
    patch: { events: unknown; analysis: string | null; analyzedAt: Date; promptVersion: string | null }
  ): Promise<void> {
    await MarketEventImpact.update(
      {
        events: patch.events,
        analysis: patch.analysis,
        analyzedAt: patch.analyzedAt,
        promptVersion: patch.promptVersion
      } as any,
      { where: { id } as any }
    )
  }

  /** 事件影响分页（时间轴数据：analyzedAt 倒序；impact/direction/tradeDate 可选过滤） */
  async paginateEventImpacts(
    options: { current: number; size: number },
    filters: { tradeDate?: string; impact?: string; direction?: string; start?: string; end?: string }
  ) {
    const where: any = {}
    if (filters.tradeDate) where.tradeDate = filters.tradeDate
    if (filters.impact) where.impact = filters.impact
    if (filters.direction) where.direction = filters.direction
    // 范围口径（2026-11-10 多粒度需求）：analyzedAt 落库为北京墙钟字符串，直接字符串比较安全
    if (filters.start) where.analyzedAt = { ...where.analyzedAt, [Op.gte]: `${filters.start} 00:00:00` } as any
    if (filters.end) where.analyzedAt = { ...where.analyzedAt, [Op.lte]: `${filters.end} 23:59:59` } as any
    return MarketEventImpact.findAndCountAll({
      where,
      order: [['analyzedAt', 'DESC'], ['id', 'DESC']],
      limit: options.size,
      offset: (options.current - 1) * options.size
    })
  }

  /** 事件详情行（详情弹窗 2026-11-16：按主键取全行） */
  async findEventImpactById(id: number) {
    return MarketEventImpact.findByPk(id)
  }

  /**
   * 事件标题精确匹配新闻原文（详情弹窗 E 区）
   * title IN 走 uk 的非最左前缀用不上，18.7K 行全扫毫秒级——实测不加索引（需求 §7）
   */
  async findNewsByTitles(titles: string[]) {
    if (!titles.length) return []
    return MarketNews.findAll({
      where: { title: { [Op.in]: titles } } as any,
      attributes: ['id', 'title', 'source', 'url', 'publishedAt', 'summary', 'multiSourceConfirmed'],
      order: [['publishedAt', 'DESC']]
    })
  }

  /**
   * 标的维度事件列表（2026-11-11 B2：自选页「标的事件回顾」抽屉）
   * targetsSnapshot 是 JSON 数组，SQL 层过滤要走 JSON 函数（仓储层禁原生 SQL）——
   * 近 90 天 findAll 后 JS 过滤 + 内存分页（行量千级，超限再优化）
   */
  async listEventImpactsBySymbol(symbol: string, options: { current: number; size: number }) {
    const since = new Date(Date.now() - 90 * 86400 * 1000)
    const rows = await MarketEventImpact.findAll({
      where: { analyzedAt: { [Op.gte]: since } } as any,
      order: [['analyzedAt', 'DESC'], ['id', 'DESC']]
    })
    const hit = (rows as any[]).filter(r =>
      Array.isArray(r.targetsSnapshot) && (r.targetsSnapshot as any[]).some(s => String(s?.symbol) === symbol)
    )
    const total = hit.length
    const records = hit.slice((options.current - 1) * options.size, options.current * options.size)
    return { rows: records, total }
  }

  // ---------- 事件后验追踪（2026-11-11 B1：T+1/T+3/T+5 回填） ----------

  /** 待后验回填的事件行（followFilledAt IS NULL） */
  async findFollowupDue() {
    return MarketEventImpact.findAll({ where: { followFilledAt: { [Op.is]: null } } as any })
  }

  /** 全量交易日历（升序日期串数组）——B1 回填一次查全行内比对，避免逐行 DISTINCT 扫描（远程库 1 分钟+ 实测坑） */
  async findTradingCalendar() {
    const rows = (await MarketQuoteDaily.findAll({
      attributes: [[Sequelize.fn('DISTINCT', Sequelize.col('tradeDate')), 'tradeDate']],
      order: [['tradeDate', 'ASC']],
      raw: true
    })) as any[]
    return rows.map(r => String(r.tradeDate).slice(0, 10))
  }

  /** 指定交易日一组标的的多源均值涨跌（口径与异动监控一致；无快照的标的跳过） */
  async findSymbolsChangeOn(symbols: string[], tradeDate: string) {
    if (!symbols.length) return []
    const rows = (await MarketQuoteDaily.findAll({
      where: { tradeDate, symbol: { [Op.in]: symbols } } as any,
      attributes: ['symbol', 'symbolName', 'changePct'],
      raw: true
    })) as any[]
    const acc = new Map<string, { name: string; vals: number[] }>()
    for (const r of rows) {
      const v = Number(r.changePct)
      if (!Number.isFinite(v)) continue
      const cur = acc.get(String(r.symbol)) ?? { name: String(r.symbolName ?? r.symbol), vals: [] }
      cur.vals.push(v)
      acc.set(String(r.symbol), cur)
    }
    return [...acc.entries()].map(([symbol, v]) => ({
      symbol,
      name: v.name,
      changePct: Math.round((v.vals.reduce((a, b) => a + b, 0) / v.vals.length) * 100) / 100
    }))
  }

  /** 后验回填写入（followT1/T3/T5 + hitLevel + followFilledAt） */
  async setEventFollowups(id: number, patch: { followT1?: unknown; followT3?: unknown; followT5?: unknown; hitLevel?: string | null }) {
    await MarketEventImpact.update({ ...patch, followFilledAt: new Date() }, { where: { id } })
  }

  /**
   * 事件影响周期聚合（2026-11-10 多粒度需求，需求文档 §4.1）
   *
   * 按 granularity 把 analyzedAt 分桶（day/week/month/quarter/year），每桶输出：
   * 判定组数、级别分布（high/medium/low）、方向分布（利好/利空/中性）、桶起止时间。
   * before（ISO 字符串）= 游标：只统计该时刻之前的桶（加载更早用），按桶末时间倒序。
   * 全程 DATE_FORMAT/SQL 函数出字符串，规避 mysql2 DATE 对象 8 小时假象（当日实测坑）。
   */
  async summarizeEventImpacts(
    granularity: 'day' | 'week' | 'month' | 'quarter' | 'year',
    opts: { before?: string; limit?: number }
  ) {
    const bucketExpr =
      granularity === 'week'
        ? // ISO 周口径（需求 §4.1）：YEARWEEK(,3) 单值桶键，跨年 W52/W53 不与次年年初混桶
          "CONCAT(YEARWEEK(analyzedAt, 3), '')"
        : granularity === 'month'
          ? "DATE_FORMAT(analyzedAt, '%Y-%m')"
          : granularity === 'quarter'
            ? "CONCAT(YEAR(analyzedAt), '-Q', QUARTER(analyzedAt))"
            : granularity === 'year'
              ? 'YEAR(analyzedAt)'
              : "DATE_FORMAT(analyzedAt, '%Y-%m-%d')"
    // MIN/MAX 也必须 DATE_FORMAT 出字符串：裸 DATE 会被 mysql2 对象化为 UTC ISO，
    // 前端 slice(0,10) 取日期会回退一天（2026-11-10 实测坑）
    const startAtExpr = granularity === 'day' ? "DATE_FORMAT(MIN(analyzedAt), '%Y-%m-%d %H:%i:%s')" : "DATE_FORMAT(MIN(analyzedAt), '%Y-%m-%d')"
    const endAtExpr = granularity === 'day' ? "DATE_FORMAT(MAX(analyzedAt), '%Y-%m-%d %H:%i:%s')" : "DATE_FORMAT(MAX(analyzedAt), '%Y-%m-%d')"
    const where = opts.before ? { analyzedAt: { [Op.lt]: opts.before } } : {}
    return MarketEventImpact.findAll({
      attributes: [
        [Sequelize.literal(bucketExpr), 'bucket'],
        [Sequelize.literal(startAtExpr), 'startAt'],
        [Sequelize.literal(endAtExpr), 'endAt'],
        [Sequelize.fn('COUNT', Sequelize.col('id')), 'total'],
        [Sequelize.fn('SUM', Sequelize.literal("impact = 'high'")), 'high'],
        [Sequelize.fn('SUM', Sequelize.literal("impact = 'medium'")), 'medium'],
        [Sequelize.fn('SUM', Sequelize.literal("impact = 'low'")), 'low'],
        [Sequelize.fn('SUM', Sequelize.literal("direction = '利好'")), 'bullish'],
        [Sequelize.fn('SUM', Sequelize.literal("direction = '利空'")), 'bearish'],
        [Sequelize.fn('SUM', Sequelize.literal("direction = '中性'")), 'neutral']
      ],
      where,
      // Literal 不在 group 类型 union（string | Fn | Col）内，断言仅过编译——运行时仍输出原 SQL 片段
      group: [Sequelize.literal(bucketExpr) as any],
      order: [[Sequelize.literal('MAX(analyzedAt)'), 'DESC']],
      limit: Math.max(1, Math.min(opts.limit ?? 26, 100)),
      raw: true
    })
  }

  /** 新闻列表（分页；direction/source 均可选——#2a 补 source、#2b direction 缺省=全局） */
  async paginateNews(options: { current: number; size: number }, direction?: string, source?: string) {
    const where: any = {}
    if (direction) where.direction = direction
    if (source) where.source = source
    return MarketNews.findAndCountAll({
      where,
      order: [['publishedAt', 'DESC']],
      limit: options.size,
      offset: (options.current - 1) * options.size
    })
  }

  /**
   * 命中统计（行数小，JS 聚合；hitRate = hit 真数 / (真+假)，pending 不计入）。
   * hold 拆分（2026-11-19 审查 P3 修复）：hold 行 hit 恒 null（computeHit 观望不判胜负），
   * 原把它们也计入 pendingCount「待回填」属语义混同——到期后也永远不会回填出 hit 值。
   * 现拆出 holdCount，pendingCount 只数 buy/reduce 的真·待回填行。
   * ⚠️ raw:true 下 mysql2 把 BOOLEAN(TINYINT(1)) 对象化为 0/1 数字——
   * 必须 truthy 归一比较（=== true/false 在 raw 形态下永远不命中，本函数实测坑）。
   */
  async hitStats(direction: string) {
    const rows = (await MarketOutlook.findAll({ where: { direction } as any, raw: true })) as any[]
    const total = rows.length
    const hitOf = (r: any): boolean | null => {
      if (r.hit === null || r.hit === undefined) return null
      return Number(r.hit) === 1
    }
    const hitCount = rows.filter(r => hitOf(r) === true).length
    const missCount = rows.filter(r => hitOf(r) === false).length
    const holdCount = rows.filter(r => r.action === 'hold').length
    const pendingCount = rows.filter(r => hitOf(r) === null && r.action !== 'hold').length
    return {
      total,
      hitCount,
      missCount,
      pendingCount,
      holdCount,
      hitRate: hitCount + missCount > 0 ? Math.round((hitCount / (hitCount + missCount)) * 10000) / 100 : null
    }
  }

  /**
   * 命中率分桶（T0-4，.docs/11-12/市场情报研判深化需求.md）：action×conviction×direction 三维度。
   * 行数小 JS 聚合（hitStats 同口径：hit 真/(真+假)，pending 不计）；
   * 附随机基准 50%（T2-9 对照——低于 50% 即不如抛硬币，直接可读）。
   */
  async hitStatsByBucket(direction: string) {
    const rows = await MarketOutlook.findAll({ where: { direction } as any, raw: true })
    const bucketOf = () => ({ total: 0, hitCount: 0, missCount: 0, hitRate: null as number | null })
    const finalize = (b: { total: number; hitCount: number; missCount: number; hitRate: number | null }) => {
      b.hitRate = b.hitCount + b.missCount > 0 ? Math.round((b.hitCount / (b.hitCount + b.missCount)) * 10000) / 100 : null
      return b
    }
    const byAction: Record<string, ReturnType<typeof bucketOf>> = {}
    const byConviction: Record<string, ReturnType<typeof bucketOf>> = {}
    const byDirection: Record<string, ReturnType<typeof bucketOf>> = {}
    for (const r of rows as any[]) {
      for (const [bucket, key] of [
        [byAction, String(r.action ?? 'unknown')],
        [byConviction, String(r.conviction ?? 'unknown')],
        [byDirection, String(r.direction ?? 'unknown')]
      ] as const) {
        const b = bucket[key] ?? bucketOf()
        // raw:true 下 MySQL TINYINT(1) 出来是数字 1/0（偶发为 '1'/'0'），严格
        // r.hit === true/false 永远不命中；未回填行（null）也不应计入 total。
        const hitValue =
          r.hit === true || r.hit === 1 || r.hit === '1'
            ? true
            : r.hit === false || r.hit === 0 || r.hit === '0'
              ? false
              : null
        if (hitValue === null) continue
        b.total += 1
        if (hitValue) b.hitCount += 1
        else b.missCount += 1
        bucket[key] = b
      }
    }
    return {
      direction,
      baselineRandom: 50,
      byAction: Object.fromEntries(Object.entries(byAction).map(([k, v]) => [k, finalize(v)])),
      byConviction: Object.fromEntries(Object.entries(byConviction).map(([k, v]) => [k, finalize(v)])),
      byDirection: Object.fromEntries(Object.entries(byDirection).map(([k, v]) => [k, finalize(v)]))
    }
  }

  // ---------- 黄金域查询（2026-11-19 分页统一治理：GoldService 直连 Model 收敛至此） ----------

  /** 分钟级 K 线分页（sourceId+granularity 必选，barTime 范围可选；barTime 升序；并行分页） */
  async pageGoldIntradayBars(
    params: { sourceId: string; granularity: string; dateFrom?: string; dateTo?: string; size: number }
  ) {
    const where: any = { sourceId: params.sourceId, granularity: params.granularity }
    if (params.dateFrom || params.dateTo) {
      where.barTime = {
        // +08:00 绝对定位（同写入侧）：进程时区无关，容器 TZ=UTC 下亦按北京墙钟比较
        ...(params.dateFrom ? { [Op.gte]: new Date(`${params.dateFrom} 00:00:00+08:00`) } : {}),
        ...(params.dateTo ? { [Op.lte]: new Date(`${params.dateTo} 23:59:59+08:00`) } : {})
      }
    }
    const [rows, count] = await Promise.all([
      MarketGoldQuoteIntraday.findAll({ where, order: [['barTime', 'ASC']], limit: params.size } as any),
      MarketGoldQuoteIntraday.count({ where } as any)
    ])
    return { rows: rows as any[], total: count }
  }

  /** 当日全品种快照（sourceType/sourceId 升序） */
  async listGoldQuotesByTradeDate(tradeDate: string) {
    return MarketGoldQuote.findAll({
      where: { tradeDate } as any,
      order: [['sourceType', 'ASC'], ['sourceId', 'ASC']]
    } as any)
  }

  /** 单品种历史序列分页（tradeDate 范围可选，tradeDate 升序；并行分页） */
  async pageGoldQuotes(
    params: { sourceId: string; dateFrom?: string; dateTo?: string; current: number; size: number }
  ) {
    const where: any = { sourceId: params.sourceId }
    if (params.dateFrom || params.dateTo) {
      where.tradeDate = {
        ...(params.dateFrom ? { [Op.gte]: params.dateFrom } : {}),
        ...(params.dateTo ? { [Op.lte]: params.dateTo } : {})
      }
    }
    const [rows, count] = await Promise.all([
      MarketGoldQuote.findAll({ where, order: [['tradeDate', 'ASC']], offset: (params.current - 1) * params.size, limit: params.size } as any),
      MarketGoldQuote.count({ where } as any)
    ])
    return { rows: rows as any[], total: count }
  }

  /** 全品种可用历史范围（去重 sourceType/sourceId/productName，sourceId 升序） */
  async listGoldQuoteSources() {
    return MarketGoldQuote.findAll({
      attributes: ['sourceType', 'sourceId', 'productName'],
      group: ['sourceType', 'sourceId', 'productName'],
      order: [['sourceId', 'ASC']]
    } as any)
  }

  /** 阈值事件分页（createdAt 降序；并行分页） */
  async pageGoldAlerts(options: { current: number; size: number }) {
    const [rows, count] = await Promise.all([
      MarketGoldAlert.findAll({ order: [['createdAt', 'DESC']], offset: (options.current - 1) * options.size, limit: options.size } as any),
      MarketGoldAlert.count()
    ])
    return { rows: rows as any[], total: count }
  }

  /** 黄金新闻流分页（关键词 title/summary OR 命中，publishedAt 可选单日区间；publishedAt 降序；并行分页） */
  async pageGoldNews(params: { current: number; size: number; keywords: string[]; publishedAtFrom?: string }) {
    const likeClauses = params.keywords.map(k => ({ title: { [Op.like]: `%${k}%` } }))
    const summaryClauses = params.keywords.map(k => ({ summary: { [Op.like]: `%${k}%` } }))
    const where: any = { [Op.or]: [...likeClauses, ...summaryClauses] }
    if (params.publishedAtFrom) {
      // 2026-11-19 审查 P3：补当日上界（原只有 gte——日报节点「当日黄金新闻」意图下
      // 17:35 生成时会把历史新闻一并卷入研判）。From 值固定 `${date} 00:00:00` 形态
      // （唯一调用方 GoldService.goldNews），同日推 23:59:59 上界。
      const day = params.publishedAtFrom.slice(0, 10)
      where.publishedAt = {
        [Op.gte]: params.publishedAtFrom,
        [Op.lte]: `${day} 23:59:59`
      }
    }
    const [rows, count] = await Promise.all([
      MarketNews.findAll({ where, order: [['publishedAt', 'DESC']], offset: (params.current - 1) * params.size, limit: params.size } as any),
      MarketNews.count({ where } as any)
    ])
    return { rows: rows as any[], total: count }
  }
}
