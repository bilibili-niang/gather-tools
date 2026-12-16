/**
 * 黄金行情服务（黄金行情监听 M1，.docs/11-12/黄金行情监听需求.md；盘中细粒度 M5，.docs/11-18/黄金盘中细粒度行情需求.md）
 *
 * 职责：源注册表逐源抓取入库（uk 幂等 upsert）/ 当日快照与历史查询 /
 * 阈值异动判定（与上一交易日快照比对，cron_config `gold_alert_threshold`）/
 * 盘中细粒度 K 线入库与查询（day/hour/min5/minute 四档，day 为 22 年历史回补，滚动保留清理）。
 * 仓储纪律：一律 Sequelize schema 查询，禁原生 SQL（§17.19）。
 * M3 邮件在 goldPull 工作流节点消费 checkThreshold 的告警结果（本服务只落库判定）。
 */
import { Op } from 'sequelize'
import { info, error } from '@/config/log4j'
import MarketGoldQuote from '@/schema/market/MarketGoldQuote'
import MarketGoldAlert from '@/schema/market/MarketGoldAlert'
import MarketGoldQuoteIntraday from '@/schema/market/MarketGoldQuoteIntraday'
import { GOLD_PROBERS } from '@/service/Workflow/utils/marketParsers/bankGold'
import {
  fetchUsdContext,
  fetchSgxKlineBars,
  todayBeijing,
  type GoldKlineGranularity
} from '@/service/Workflow/utils/marketParsers/bankGold/sgx'
import { fetchSinaFuturesBars, type SinaFuturesGranularity } from '@/service/Workflow/utils/marketParsers/bankGold/sinaFutures'
import CronConfigRepository from '@/repository/CronConfigRepository'
import MarketRepository from '@/repository/MarketRepository'
import { sendMail } from '@/service/Report/mailer'
import { renderGoldAlertMail, type GoldAlertMailItem } from '@/service/Market/mailTemplates'
import { warnThrottled, shouldLog } from '@/utils/logThrottle'

export interface GoldPullResult {
  okCount: number
  failCount: number
  /** key → 错误消息（单源失败不中断整轮） */
  sourceStatus: Record<string, string>
  total: number
  /** 本轮是否发出了阈值异动邮件 */
  mailed: boolean
  /** 本轮细粒度 bar 入库行数（day/hour/min5/minute 合计；失败为 0 且记 sourceStatus.intraday） */
  intradayRows: number
}

/** 阈值配置（cron_config gold_alert_threshold，元/克与百分比任一超即告警） */
interface GoldThreshold {
  amt: number
  pct: number
}

const DEFAULT_THRESHOLD: GoldThreshold = { amt: 2, pct: 0.8 }

export class GoldService {
  private configRepo = new CronConfigRepository()
  private marketRepo = new MarketRepository()

  /** 逐源抓取 → upsert → 阈值判定 → 盘中细粒度 K 线入库（工作流节点与手动 pull 接口共用同一方法） */
  async pullAndSave(): Promise<GoldPullResult> {
    const sourceStatus: Record<string, string> = {}
    let okCount = 0
    let total = 0
    /** 本轮 sgx 快照（细粒度 K 线按其 sourceId 拉取，品种名同步） */
    let sgxQuotes: Array<{ sourceId: string; productName: string | null }> = []
    /** 本轮期货快照（sinaFutures prober 产出，K 线拉取同款） */
    let futuresQuotes: Array<{ sourceId: string; productName: string | null }> = []

    for (const prober of GOLD_PROBERS) {
      try {
        const { quotes } = await prober.fetch()
        // bulkCreate updateOnDuplicate：uk (sourceType, sourceId, tradeDate) 同日重抓覆盖
        await MarketGoldQuote.bulkCreate(quotes as any, {
          updateOnDuplicate: ['latestPrice', 'buyPrice', 'sellPrice', 'prevClose', 'changeAmt', 'changePct', 'pullTime', 'extra', 'updatedAt']
        })
        okCount += 1
        total += quotes.length
        if (prober.sourceType === 'sgx') {
          sgxQuotes = quotes.map(q => ({ sourceId: q.sourceId, productName: q.productName }))
        } else if (prober.sourceType === 'sinaFutures') {
          futuresQuotes = quotes.map(q => ({ sourceId: q.sourceId, productName: q.productName }))
        }
        await this.checkThreshold(quotes as any)
      } catch (e: unknown) {
        sourceStatus[prober.key] = e instanceof Error ? e.message : String(e)
      }
    }

    // 细粒度四档 K 线入库（独立 try/catch——细粒度失败不影响日级快照与告警主链路）
    let intradayRows = 0
    if (sgxQuotes.length > 0) {
      try {
        intradayRows += await this.pullIntraday(sgxQuotes)
      } catch (e: unknown) {
        sourceStatus['intraday'] = e instanceof Error ? e.message : String(e)
      }
    }
    // 期货三档 K 线（M7：day 2008 起全历史 / hour 约 5 个月 / min5 约 13 天；无 minute 档）
    if (futuresQuotes.length > 0) {
      try {
        intradayRows += await this.pullFuturesIntraday(futuresQuotes)
      } catch (e: unknown) {
        sourceStatus['sina-futures-intraday'] = e instanceof Error ? e.message : String(e)
      }
    }

    // 本轮新增告警即发邮件（阈值异动即时推送；无异动静默）。
    // 业务收敛在 service 层——工作流节点与手动 pull 接口双方复用（§8.1 惯例）。
    let mailed = false
    try {
      mailed = await this.sendPendingAlertMail()
    } catch (e: unknown) {
      // 邮件失败不反推抓取失败（抓取已入库），告警保持 notified=false 供下一轮重发；
      // 30 分钟节流：源异常时逐轮 error 刷屏 app_log（2026-11-18 日志治理）
      warnThrottled('gold:mail', 30 * 60 * 1000, `[GoldService] 告警邮件发送失败（30 分钟节流）：${e instanceof Error ? e.message : String(e)}`)
    }

    const result: GoldPullResult = { okCount, failCount: Object.keys(sourceStatus).length, sourceStatus, total, mailed, intradayRows }

    // T0-3：美元背景入管道（抓取失败不阻塞主链路，当日键 KV 滚动）——日报与 M4 黄金 prompt 同源
    if (okCount > 0) {
      try {
        const usd = await fetchUsdContext()
        await this.configRepo.setJson(`gold_macro_context:${todayBeijing()}`, { usd, pulledAt: new Date() }, '黄金美元背景（当日滚动）')
      } catch (e: unknown) {
        sourceStatus['usd-context'] = e instanceof Error ? e.message : String(e)
        result.failCount = Object.keys(sourceStatus).length
      }
    }

    info(`[GoldService] pull 完成 ok=${okCount} fail=${result.failCount} total=${total} intraday=${intradayRows} mailed=${mailed}`)
    return result
  }

  /**
   * 细粒度入库：逐品种拉 day/hour/min5/minute 四档 K 线 → uk 幂等 upsert → 分钟线滚动清理。
   * day 为历史回补主力（全历史至 2004 年，单品种 5000+ 根，lmt=10000 在 fetch 层）。
   * 单品种/单档失败记入返回的 errors（不中断其他品种——与 prober 逐源纪律一致）；
   * 全部失败时抛错由调用方记 sourceStatus.intraday。
   */
  private async pullIntraday(sgxQuotes: Array<{ sourceId: string; productName: string | null }>): Promise<number> {
    const granularities: GoldKlineGranularity[] = ['day', 'hour', 'min5', 'minute']
    let rows = 0
    const errors: string[] = []

    for (const q of sgxQuotes) {
      for (const granularity of granularities) {
        try {
          const { bars } = await fetchSgxKlineBars({ sourceId: q.sourceId, productName: q.productName, granularity })
          if (!bars.length) continue
          // barTime 显式 +08:00 绝对定位再交给 Sequelize：DataTypes.DATE 落库时会把 naive 串经
          // new Date() 按进程时区解析——生产容器 TZ=UTC 曾因此整体 +8 小时（与本地正确套并存成双套，
          // 2026-11-18 清库重拉）。显式定位后存库值恒等于源墙钟串，与进程时区无关。
          const dated = bars.map(b => ({ ...b, barTime: new Date(`${b.barTime}+08:00`) }))
          await MarketGoldQuoteIntraday.bulkCreate(dated as any, {
            updateOnDuplicate: ['productName', 'open', 'high', 'low', 'close', 'volume', 'amount', 'updatedAt']
          })
          rows += bars.length
        } catch (e: unknown) {
          errors.push(`${q.sourceId}/${granularity}: ${e instanceof Error ? e.message : String(e)}`)
        }
      }
    }

    if (errors.length) {
      // 部分失败不抛（已入库的保留）；全失败时 rows=0 且 errors 全量，交调用方上报。
      // 部分失败 warn 走 30 分钟节流（逐轮固定 error 会刷屏 app_log，2026-11-18 日志治理）；
      // 全失败走 shouldLog 同窗节流的 error（保留 error 级别，但同因 30 分钟只记一条）
      if (rows === 0) {
        if (shouldLog('gold:intraday-all-fail', 30 * 60 * 1000)) {
          error(`[GoldService] 细粒度全失败（30 分钟节流）：${errors.join('；').slice(0, 800)}`)
        }
        throw new Error(errors.join('；').slice(0, 800))
      }
      warnThrottled('gold:intraday-partial', 30 * 60 * 1000, `[GoldService] 细粒度部分失败（30 分钟节流）：${errors.join('；').slice(0, 800)}`)
    }

    await this.cleanIntradayRetention()
    info(`[GoldService] 细粒度入库 ${rows} 行（${sgxQuotes.length} 品种 × day/hour/min5/minute）`)
    return rows
  }

  /**
   * 期货三档 K 线入库（M7）：AU0/AG0 × day/hour/min5，uk 幂等 upsert（与现货共用表与清理链路）。
   * 新浪 getFewMinLine 固定 1023 根（接口上限），day 2008 起全历史；无 minute 档（与东财现货同深无增量）。
   */
  private async pullFuturesIntraday(futuresQuotes: Array<{ sourceId: string; productName: string | null }>): Promise<number> {
    const granularities: SinaFuturesGranularity[] = ['day', 'hour', 'min5']
    let rows = 0
    const errors: string[] = []

    for (const q of futuresQuotes) {
      for (const granularity of granularities) {
        try {
          const { bars } = await fetchSinaFuturesBars({ sourceId: q.sourceId, productName: q.productName, granularity })
          if (!bars.length) continue
          // 与现货同款 +08:00 绝对定位（进程时区无关，2026-11-18 时区事故修复同款写法）
          const dated = bars.map(b => ({ ...b, barTime: new Date(`${b.barTime}+08:00`) }))
          await MarketGoldQuoteIntraday.bulkCreate(dated as any, {
            updateOnDuplicate: ['productName', 'open', 'high', 'low', 'close', 'volume', 'amount', 'updatedAt']
          })
          rows += bars.length
        } catch (e: unknown) {
          errors.push(`${q.sourceId}/${granularity}: ${e instanceof Error ? e.message : String(e)}`)
        }
      }
    }

    if (errors.length) {
      // 同现货 pullIntraday：全失败 error 节流 + 抛错截断；部分失败 warn 节流（2026-11-18 日志治理）
      if (rows === 0) {
        if (shouldLog('gold:futures-all-fail', 30 * 60 * 1000)) {
          error(`[GoldService] 期货细粒度全失败（30 分钟节流）：${errors.join('；').slice(0, 800)}`)
        }
        throw new Error(errors.join('；').slice(0, 800))
      }
      warnThrottled('gold:futures-partial', 30 * 60 * 1000, `[GoldService] 期货细粒度部分失败（30 分钟节流）：${errors.join('；').slice(0, 800)}`)
    }
    info(`[GoldService] 期货细粒度入库 ${rows} 行（${futuresQuotes.length} 品种 × day/hour/min5）`)
    return rows
  }

  /** 分钟线滚动保留（cron_config gold_intraday_retention_days，默认 90 天；小时线长期保留） */
  private async cleanIntradayRetention(): Promise<void> {
    const days = await this.configRepo.getJson<number>('gold_intraday_retention_days', 90)
    const cutoff = new Date(Date.now() - days * 24 * 3600 * 1000)
    const deleted = await MarketGoldQuoteIntraday.destroy({
      where: { granularity: 'minute', barTime: { [Op.lt]: cutoff } }
    })
    if (deleted > 0) info(`[GoldService] 分钟线保留清理：删除 ${deleted} 行（${days} 天前）`)
  }

  /**
   * 细粒度序列查询（走势 Tab 日线/小时线/5分钟/分钟线）。
   * barTime 升序；size 上限 10000（日线全历史 AU9999 已 5565 根，5000 会截断）。
   * DECIMAL 列 mysql2 返回字符串，出口统一 Number() 归一（market_gold_quote 邮件出口同坑先例）。
   */
  async bars(params: { sourceId: string; granularity: GoldKlineGranularity; dateFrom?: string; dateTo?: string; size?: number }) {
    const size = Math.min(Math.max(1, Number(params.size) || 2000), 10000)
    const { rows, total: count } = await this.marketRepo.pageGoldIntradayBars({
      sourceId: params.sourceId,
      granularity: params.granularity,
      dateFrom: params.dateFrom,
      dateTo: params.dateTo,
      size
    })
    const records = rows.map(r => ({
      barTime: r.barTime,
      open: r.open === null ? null : Number(r.open),
      high: r.high === null ? null : Number(r.high),
      low: r.low === null ? null : Number(r.low),
      close: r.close === null ? null : Number(r.close),
      volume: r.volume === null ? null : Number(r.volume),
      amount: r.amount === null ? null : Number(r.amount)
    }))
    return { records, granularity: params.granularity, total: count }
  }

  /** 当日（默认最新 tradeDate）全品种快照 */
  async listQuotes(params: { tradeDate?: string }) {
    const tradeDate = params.tradeDate || (await this.latestTradeDate())
    if (!tradeDate) return { records: [], tradeDate: null }
    const records = await this.marketRepo.listGoldQuotesByTradeDate(tradeDate)
    return { records, tradeDate }
  }

  /** 单品种历史序列（tradeDate 升序，走势图消费；分页下沉 MarketRepository） */
  async history(params: { sourceId: string; dateFrom?: string; dateTo?: string; current?: number; size?: number }) {
    const current = Math.max(1, Number(params.current) || 1)
    const size = Math.min(Math.max(1, Number(params.size) || 60), 500)
    const { rows, total } = await this.marketRepo.pageGoldQuotes({
      sourceId: params.sourceId,
      dateFrom: params.dateFrom,
      dateTo: params.dateTo,
      current,
      size
    })
    return { records: rows, total, current, size }
  }

  /** 全品种可用历史范围（前端走势图的品种下拉与日期范围提示） */
  async historySources() {
    const rows = await this.marketRepo.listGoldQuoteSources()
    return { records: rows }
  }

  /** 阈值事件分页 */
  async listAlerts(params: { current?: number; size?: number }) {
    const current = Math.max(1, Number(params.current) || 1)
    const size = Math.min(Math.max(1, Number(params.size) || 20), 100)
    const { rows, total } = await this.marketRepo.pageGoldAlerts({ current, size })
    return { records: rows, total, current, size }
  }

  /** 黄金新闻关键词（cron_config gold_news_keywords，单一数据源） */
  async goldNewsKeywords(): Promise<string[]> {
    return this.configRepo.getJson<string[]>('gold_news_keywords', [
      '黄金', '金价', '贵金属', '积存金', '金条', 'AU9999', '伦敦金', 'COMEX', '美联储'
    ])
  }

  /**
   * 黄金新闻流（M4）：market_news 全源数据按关键词过滤（title/summary 任一命中），
   * publishedAt 倒序分页——不建新表不双写，接口层过滤（需求文档 §3.1）。
   * 供前端消息段与 goldDailyMail 日报节点共用。
   */
  async goldNews(params: { current?: number; size?: number; tradeDate?: string }) {
    const current = Math.max(1, Number(params.current) || 1)
    const size = Math.min(Math.max(1, Number(params.size) || 20), 100)
    const keywords = await this.goldNewsKeywords()
    const { rows, total } = await this.marketRepo.pageGoldNews({
      current,
      size,
      keywords,
      publishedAtFrom: params.tradeDate ? `${params.tradeDate} 00:00:00` : undefined
    })
    return { records: rows, total, current, size, keywords }
  }

  /** 阈值判定：与该品种上一交易日快照比，超 cron_config 阈值落 MarketGoldAlert（同日同源去重）。
   * 期货品种（sinaFutures）跳过——期货价格含杠杆溢价/结算价口径，与现货同阈值必误报（M7 §8）。 */
  private async checkThreshold(quotes: Array<{ sourceType?: 'sgx' | 'bank' | 'sinaFutures'; sourceId: string; latestPrice: number | null; prevClose: number | null; productName: string | null; tradeDate: string }>) {
    // sinaFutures 源整批跳过（期货价 ≠ 现货阈值口径，M7 需求 §8）
    if (quotes.length && quotes[0].sourceType === 'sinaFutures') return
    const threshold = await this.configRepo.getJson<GoldThreshold>('gold_alert_threshold', DEFAULT_THRESHOLD)
    for (const q of quotes) {
      const prev = await this.prevSnapshot(q.sourceId, q.tradeDate)
      // 基准优先取库内上一快照，无历史时用源自带 prevClose（首日接入场景）
      const base = prev?.latestPrice ?? q.prevClose
      const curr = q.latestPrice
      if (!base || !curr) continue
      const changeAmt = Number((curr - base).toFixed(2))
      const changePct = Number(((changeAmt / base) * 100).toFixed(4))
      const hit = Math.abs(changeAmt) >= threshold.amt || Math.abs(changePct) >= threshold.pct
      if (!hit) continue

      // 同 sourceId + tradeDate 已有告警则跳过（盘中多轮抓取防重复推送）
      const dup = await MarketGoldAlert.findOne({ where: { sourceId: q.sourceId, tradeDate: q.tradeDate } })
      if (dup) continue

      await MarketGoldAlert.create({
        // 按行实际 sourceType 透传（2026-11-19 审查 P3 修复：原硬编码 'sgx'，
        // M2 银行源接入后告警会被误记为上金所来源——types 清洗按此列分流）
        sourceType: q.sourceType ?? 'sgx',
        sourceId: q.sourceId,
        productName: q.productName,
        tradeDate: q.tradeDate,
        prevPrice: base,
        currPrice: curr,
        changeAmt,
        changePct,
        direction: changeAmt > 0 ? 'up' : 'down',
        thresholdAmt: threshold.amt,
        thresholdPct: threshold.pct,
        notified: false
      } as any)
      info(`[GoldService] 阈值告警 ${q.sourceId} ${base}→${curr}（${changePct}%）`)
    }
  }

  /**
   * 发送未通知的阈值告警邮件（notified=false → 发送 → 回写 notified/notifiedAt）。
   * 无未通知告警静默不发；发送失败抛错由调用方记日志（告警保持未通知供下轮重发）。
   */
  private async sendPendingAlertMail(): Promise<boolean> {
    const pending = await MarketGoldAlert.findAll({ where: { notified: false }, order: [['id', 'ASC']] })
    if (!pending.length) return false

    const now = new Date(Date.now() + 8 * 3600 * 1000)
    const hhmm = `${String(now.getUTCHours()).padStart(2, '0')}:${String(now.getUTCMinutes()).padStart(2, '0')}`
    const items: GoldAlertMailItem[] = pending.map(a => ({
      sourceId: a.sourceId,
      productName: a.productName,
      // DECIMAL 列 mysql2 返回字符串——邮件出口统一 Number() 归一（market_quote_daily 同坑先例）
      prevPrice: a.prevPrice === null ? null : Number(a.prevPrice),
      currPrice: a.currPrice === null ? null : Number(a.currPrice),
      changeAmt: a.changeAmt === null ? null : Number(a.changeAmt),
      changePct: a.changePct === null ? null : Number(a.changePct),
      direction: a.direction
    }))
    const tradeDate = pending[0].tradeDate
    const { html, subject } = renderGoldAlertMail({ tradeDate, time: hhmm, items })
    await sendMail({ subject, html })

    // 回写已通知（批量：按本轮 id 集合）
    const ids = pending.map(a => a.id)
    await MarketGoldAlert.update(
      { notified: true, notifiedAt: new Date() },
      { where: { id: { [Op.in]: ids } } }
    )
    info(`[GoldService] 阈值异动邮件已发：${items.length} 条（${ids.join(',')}）`)
    return true
  }

  /** 上一交易日快照（tradeDate 严格小于当前的最近一行） */
  private async prevSnapshot(sourceId: string, tradeDate: string) {
    return MarketGoldQuote.findOne({
      where: { sourceId, tradeDate: { [Op.lt]: tradeDate } },
      order: [['tradeDate', 'DESC']]
    })
  }

  private async latestTradeDate(): Promise<string | null> {
    const row = await MarketGoldQuote.findOne({ order: [['tradeDate', 'DESC']], attributes: ['tradeDate'] })
    return row?.tradeDate ?? null
  }
}

export default GoldService
