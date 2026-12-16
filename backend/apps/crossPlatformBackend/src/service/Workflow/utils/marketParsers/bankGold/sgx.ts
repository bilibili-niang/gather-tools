/**
 * 上海黄金交易所现货行情 prober（黄金行情监听 M1，.docs/11-12/黄金行情监听需求.md）
 *
 * 数据源 = 东财 push2 公开接口 m:118 板块（上金所现货 21 品种，2026-11-12 实测拉通）：
 * - 列表 https://push2.eastmoney.com/api/qt/clist/get?fs=m:118&fields=f12,f14,f2,f3,f4,f18
 *   f12=品种代码(AU9999) f14=名称(黄金9999) f2=最新价×100 f3=涨跌幅×100 f4=涨跌额×100 f18=昨收×100
 * - eastmoney 已是行情源之一（MarketService quoteSources），push2 API 家族稳定性最好
 * 仅保留「黄金」品种（白银/铂金不进本需求口径）。
 */
import { info } from '@/config/log4j'
import { todayBeijing } from '../../beijingDate'

const CLIST_URL = 'https://push2.eastmoney.com/api/qt/clist/get'
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36'

/** 归一后的黄金行情行（service upsert 消费；sourceType: sgx=上金所现货 | bank=银行积存金预留 | sinaFutures=期货主连 M7） */
export interface NormalizedGoldQuote {
  sourceType: 'sgx' | 'bank' | 'sinaFutures'
  sourceId: string
  productName: string | null
  latestPrice: number | null
  buyPrice: number | null
  sellPrice: number | null
  prevClose: number | null
  changeAmt: number | null
  changePct: number | null
  /** push2 无交易日字段，抓取日即交易日（盘中抓取=当日，盘后抓取=当日收盘态；北京墙钟口径） */
  tradeDate: string
  extra: any
}

/** push2 价格字段为 ×100 整数（85133 → 851.33），除以 100 归一 */
const scale = (v: unknown): number | null => {
  const n = Number(v)
  return Number.isFinite(n) && n !== 0 ? n / 100 : null
}

/** 北京墙钟日期（真源 beijingDate.ts，消除分散手写） */
export { todayBeijing }

export async function fetchSgxGoldQuotes(): Promise<{ quotes: NormalizedGoldQuote[] }> {
  const url = `${CLIST_URL}?pn=1&pz=50&fs=${encodeURIComponent('m:118')}&fields=f12,f14,f2,f3,f4,f18`
  const res = await fetch(url, { headers: { 'User-Agent': UA, 'Referer': 'https://quote.eastmoney.com/' } })
  if (!res.ok) throw new Error(`push2 clist HTTP ${res.status}`)
  const json: any = await res.json()
  // diff 是对象形态 {0:{...},1:{...}}（非数组），Object.values 归一
  const diff: any[] = Object.values(json?.data?.diff ?? {})
  if (!diff.length) throw new Error('push2 clist 空数据（data.diff 无行）')

  const tradeDate = todayBeijing()
  const quotes: NormalizedGoldQuote[] = diff
    .filter((d: any) => typeof d.f14 === 'string' && d.f14.includes('黄金'))
    .map((d: any) => ({
      sourceType: 'sgx' as const,
      sourceId: String(d.f12),
      productName: String(d.f14),
      latestPrice: scale(d.f2),
      buyPrice: null,
      sellPrice: null,
      prevClose: scale(d.f18),
      changeAmt: scale(d.f4),
      changePct: scale(d.f3),
      tradeDate,
      extra: { raw: { f12: d.f12, f14: d.f14 } }
    }))
  if (!quotes.length) throw new Error('push2 clist 无「黄金」品种（源结构可能变动）')
  info(`[goldProber/sgx] 拉取 ${quotes.length} 个上金所黄金品种`)
  return { quotes }
}

/** 美元背景（黄金研判/日报的锚定输入；100.UDI 实测拉通——美债收益率 push2 无此形态，备案） */
export interface UsdContext {
  latest: number
  prevClose: number
  changePct: number
}

export async function fetchUsdContext(): Promise<UsdContext> {
  const url = 'https://push2.eastmoney.com/api/qt/stock/get?secid=100.UDI&fields=f43,f57,f58,f60'
  const res = await fetch(url, { headers: { 'User-Agent': UA, 'Referer': 'https://quote.eastmoney.com/' } })
  if (!res.ok) throw new Error(`push2 stock HTTP ${res.status}`)
  const json: any = await res.json()
  const d = json?.data
  const latest = scale(d?.f43)
  const prevClose = scale(d?.f60)
  if (latest === null || prevClose === null || !prevClose) throw new Error('美元指数数据缺失（100.UDI 形态变动）')
  return { latest, prevClose, changePct: Number((((latest - prevClose) / prevClose) * 100).toFixed(2)) }
}

// ============ 盘中细粒度 K 线（黄金盘中细粒度行情，.docs/11-18/黄金盘中细粒度行情需求.md） ============

/** 细粒度粒度档（源端回补深度实测 2026-11-18）：day = klt=101（全历史至 2004 年）| hour = klt=60 / min5 = klt=5（约 13 天）| minute = klt=1（约 2 天） */
export type GoldKlineGranularity = 'day' | 'hour' | 'min5' | 'minute'

const KLINE_URL = 'https://push2his.eastmoney.com/api/qt/stock/kline/get'

/** 归一后的细粒度 bar（service upsert 消费） */
export interface NormalizedGoldBar {
  sourceType: 'sgx'
  sourceId: string
  productName: string | null
  granularity: GoldKlineGranularity
  /** K 线起点（北京墙钟，'YYYY-MM-DD HH:mm'） */
  barTime: string
  open: number | null
  high: number | null
  low: number | null
  close: number | null
  volume: number | null
  amount: number | null
}

const kltOf = (g: GoldKlineGranularity): number => (g === 'day' ? 101 : g === 'hour' ? 60 : g === 'min5' ? 5 : 1)

/** K 线行数值转 number（空串/非数值 → null，不造 0——0 是真实价不可与缺失混淆） */
const barNum = (v: string | undefined): number | null => {
  if (v === undefined || v === '' || v === '-') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/**
 * 解析 push2his K 线响应（纯函数，单测直测）。
 * 列序（2026-11-18 AU9999 实测）：date,open,close,high,low,volume,amount,amplitude。
 * date 格式由档位决定预期：day = 'YYYY-MM-DD'（日线无时分，归一 00:00:00 起点）；
 * hour/min5/minute 带时分（如 '2026-11-05 21:00'）。格式不符即抛错（档位期望是唯一口径，不是兜底分支）。
 * 格式漂移抛错（不静默产空——源结构变动要能被 sourceStatus 看见）。
 */
export function parseSgxKline(json: any, opts: { sourceId: string; productName?: string | null; granularity: GoldKlineGranularity }): NormalizedGoldBar[] {
  const klines: unknown = json?.data?.klines
  if (!Array.isArray(klines)) throw new Error(`push2his K 线无数据（${opts.sourceId}）：接口改版或 secid 无效`)
  const datePattern = opts.granularity === 'day' ? /^\d{4}-\d{2}-\d{2}$/ : /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/
  const bars: NormalizedGoldBar[] = []
  for (const line of klines) {
    if (typeof line !== 'string') throw new Error(`push2his K 线行非字符串（${opts.sourceId}）`)
    const p = line.split(',')
    if (p.length < 7 || !datePattern.test(p[0])) {
      throw new Error(`push2his K 线行格式漂移（${opts.sourceId}/${opts.granularity}）：${line.slice(0, 60)}`)
    }
    bars.push({
      sourceType: 'sgx',
      sourceId: opts.sourceId,
      productName: opts.productName ?? null,
      granularity: opts.granularity,
      barTime: opts.granularity === 'day' ? `${p[0]} 00:00:00` : p[0],
      open: barNum(p[1]),
      close: barNum(p[2]),
      high: barNum(p[3]),
      low: barNum(p[4]),
      volume: barNum(p[5]),
      amount: barNum(p[6])
    })
  }
  return bars
}

/**
 * 拉取单品种 K 线（day/hour/min5/minute 一档一次请求）。
 * secid = 118.<品种代码>（m:118 板块口径，2026-11-18 实测）。
 * lmt 按档位：day 全历史已 5565 根且逐年增，取 10000 防截断；分钟系源端深度有限，5000 余量充足。
 */
export async function fetchSgxKlineBars(opts: {
  sourceId: string
  productName?: string | null
  granularity: GoldKlineGranularity
  signal?: AbortSignal
}): Promise<{ bars: NormalizedGoldBar[] }> {
  const url =
    `${KLINE_URL}?secid=118.${encodeURIComponent(opts.sourceId)}` +
    '&fields1=f1,f2,f3&fields2=f51,f52,f53,f54,f55,f56,f57,f58' +
    `&klt=${kltOf(opts.granularity)}&fqt=1&end=20500101&lmt=${opts.granularity === 'day' ? 10000 : 5000}`
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Referer: 'https://quote.eastmoney.com/' },
    ...(opts.signal ? { signal: opts.signal } : {})
  })
  if (!res.ok) throw new Error(`push2his K 线 HTTP ${res.status}`)
  const json = await res.json()
  const bars = parseSgxKline(json, opts)
  return { bars }
}
