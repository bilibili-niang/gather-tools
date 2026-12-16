/**
 * 新浪期货行情 prober（黄金期货行情源接入 M7，.docs/11-18/黄金期货行情源接入需求.md）
 *
 * 数据源 = 新浪期货公开接口（2026-11-18 实测拉通）：
 * - 实时报价 https://hq.sinajs.cn/list=nf_AU0（逗号分隔串，分号结尾）
 * - 分钟/小时 K 线 https://stock2.finance.sina.com.cn/futures/api/jsonp.php/var%20_t=/InnerFuturesNewService.getFewMinLine
 *   ?symbol=AU0&type=60|5 —— 前缀反爬注释头 + `var _t=(JSON数组)` 包裹，固定返回最近 1023 根（count 参数无效）
 * - 日 K 线 .../InnerFuturesNewService.getDailyKLine?symbol=AU0 —— 同包裹形态，2008-01-09 起全历史 4592+ 根
 * 品种固定主连两个：AU0（沪金主连）/ AG0（沪银主连）——0 后缀为新浪主连约定，不接分月合约（换月断层无研判价值）。
 * 价格口径：沪金期货报价 元/克（与现货同口径）；沪银 元/千克（贵金属期货口径，前端展示注明）。
 * 时区：新浪 K 线 d 字段即北京墙钟（夜盘 21:00 起），直接入库不做 UTC 换算（§8.1 铁律）。
 */
import { info } from '@/config/log4j'
import { todayBeijing, type NormalizedGoldQuote } from './sgx'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36'
const MINLINE_URL = 'https://stock2.finance.sina.com.cn/futures/api/jsonp.php/var%20_t=/InnerFuturesNewService.getFewMinLine'
const DAILY_URL = 'https://stock2.finance.sina.com.cn/futures/api/jsonp.php/var%20_t=/InnerFuturesNewService.getDailyKLine'

/** 期货主连品种注册表（sourceId = 新浪 symbol，productName 展示名） */
export const SINA_FUTURES_PRODUCTS = [
  { sourceId: 'AU0', productName: '沪金主连' },
  { sourceId: 'AG0', productName: '沪银主连' }
] as const

/** 剥离新浪 jsonp 反爬包裹：反爬注释头 + `var _t=(数组)` → 数组原文（非该形态即抛错，格式漂移不静默） */
export function stripSinaJsonp(text: string): string {
  const marker = '_t=('
  const idx = text.indexOf(marker)
  if (idx < 0) throw new Error(`新浪期货响应无 _t=( 包裹（接口改版）：${text.slice(0, 60)}`)
  return text.slice(idx + marker.length).replace(/\)\s*;?\s*$/, '')
}

/** 新浪期货实时报价行解析（hq.sinajs `nf_` 系逗号分隔串；2026-11-18 AU0 实测字段序） */
export function parseSinaFuturesQuote(raw: string, opts: { sourceId: string; productName: string }): NormalizedGoldQuote {
  const parts = raw.split(',')
  // 字段序（nf_AU0 实测，0 起）：0 名称 1 合约乘数 2 最小变动 3 报价单位 4 昨结算 5 昨收盘 6 今开盘 7 最高 8 最低
  // 9 最新价 10 昨持仓 11 12 买价量…/卖价量…尾部五档。价格口径随品种：沪金元/克、沪银元/千克。
  const num = (s: string | undefined): number | null => {
    const n = Number(s)
    return s !== undefined && s !== '' && Number.isFinite(n) && n > 0 ? n : null
  }
  const prevSettle = num(parts[4])
  const open = num(parts[6])
  const high = num(parts[7])
  const low = num(parts[8])
  const latest = num(parts[9])
  if (latest === null) throw new Error(`新浪期货报价无价格（${opts.sourceId}）：${raw.slice(0, 60)}`)
  const changeAmt = prevSettle ? Number((latest - prevSettle).toFixed(2)) : null
  return {
    sourceType: 'sinaFutures',
    sourceId: opts.sourceId,
    productName: opts.productName,
    latestPrice: latest,
    buyPrice: null,
    sellPrice: null,
    prevClose: prevSettle, // 期货昨收口径 = 昨结算价
    changeAmt,
    changePct: changeAmt !== null && prevSettle ? Number(((changeAmt / prevSettle) * 100).toFixed(2)) : null,
    tradeDate: todayBeijing(),
    extra: { raw: { date: parts[17], open, high, low, prevClose0: parts[5] } }
  }
}

/** 实时报价批量拉取（hq.sinajs 多 code 逗号合并一请求） */
export async function fetchSinaFuturesQuotes(): Promise<{ quotes: NormalizedGoldQuote[] }> {
  const codes = SINA_FUTURES_PRODUCTS.map(p => `nf_${p.sourceId}`).join(',')
  const res = await fetch(`https://hq.sinajs.cn/list=${codes}`, {
    headers: { 'User-Agent': UA, Referer: 'https://finance.sina.com.cn/' }
  })
  if (!res.ok) throw new Error(`hq.sinajs HTTP ${res.status}`)
  // 响应行形态：var hq_str_nf_AU0="...";\n var hq_str_nf_AG0="...";（GBK 编码残缺仅影响名称字段，行情数值 ASCII 安全）
  const text = await res.text()
  const quotes: NormalizedGoldQuote[] = []
  for (const p of SINA_FUTURES_PRODUCTS) {
    const m = text.match(new RegExp(`hq_str_nf_${p.sourceId}="([^"]*)"`))
    if (!m) throw new Error(`新浪期货报价缺 ${p.sourceId} 行（源结构变动）`)
    quotes.push(parseSinaFuturesQuote(m[1], p))
  }
  info(`[goldProber/sinaFutures] 拉取 ${quotes.length} 个期货主连报价`)
  return { quotes }
}

// ============ 期货 K 线（day/hour/min5 三档；不接 minute——新浪 t=1 与东财现货同深无增量） ============

/** 期货 K 线粒度档：day = getDailyKLine（2008 起全历史）| hour = t=60（约 5 个月）| min5 = t=5（约 13 天） */
export type SinaFuturesGranularity = 'day' | 'hour' | 'min5'

/** 归一后的期货 bar（与现货 NormalizedGoldBar 同构，sourceType='sinaFutures'） */
export interface NormalizedFuturesBar {
  sourceType: 'sinaFutures'
  sourceId: string
  productName: string | null
  granularity: SinaFuturesGranularity
  /** K 线起点（北京墙钟，'YYYY-MM-DD HH:mm'） */
  barTime: string
  open: number | null
  high: number | null
  low: number | null
  close: number | null
  volume: number | null
  amount: null
}

/**
 * 解析新浪期货 K 线响应（纯函数，单测直测）。
 * 行形态（2026-11-18 AU0 实测）：{"d":"2026-06-22 09:30:00","o":"917.200","h":"922.220","l":"916.960","c":"919.000","v":"33212","p":"168243"}
 * d=起点（day 档无时分，归一 00:00:00）| o/h/l/c=OHLC | v=成交量 | p=持仓量（amount 列不适用期货源恒 null）。
 * 字段缺失/格式漂移即抛错（不静默产空）。
 */
export function parseSinaFuturesKline(
  arr: unknown,
  opts: { sourceId: string; productName?: string | null; granularity: SinaFuturesGranularity }
): NormalizedFuturesBar[] {
  if (!Array.isArray(arr)) throw new Error(`新浪期货 K 线无数据（${opts.sourceId}）：接口改版或 symbol 无效`)
  const bars: NormalizedFuturesBar[] = []
  for (const row of arr) {
    if (!row || typeof row !== 'object' || typeof (row as any).d !== 'string') {
      throw new Error(`新浪期货 K 线行格式漂移（${opts.sourceId}/${opts.granularity}）：${JSON.stringify(row).slice(0, 60)}`)
    }
    const r = row as Record<string, string>
    const datePattern = opts.granularity === 'day' ? /^\d{4}-\d{2}-\d{2}$/ : /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/
    if (!datePattern.test(r.d)) {
      throw new Error(`新浪期货 K 线行时间格式漂移（${opts.sourceId}/${opts.granularity}）：${r.d}`)
    }
    const num = (s: string | undefined): number | null => {
      if (s === undefined || s === '' || s === '-') return null
      const n = Number(s)
      return Number.isFinite(n) ? n : null
    }
    bars.push({
      sourceType: 'sinaFutures',
      sourceId: opts.sourceId,
      productName: opts.productName ?? null,
      granularity: opts.granularity,
      // 新浪 hour 行 d 带秒（09:30:00），归一到分与现货口径一致；day 无时分归一自然日 00:00:00
      barTime: opts.granularity === 'day' ? `${r.d} 00:00:00` : r.d.slice(0, 16),
      open: num(r.o),
      high: num(r.h),
      low: num(r.l),
      close: num(r.c),
      volume: num(r.v),
      amount: null
    })
  }
  return bars
}

/**
 * 拉取单品种期货 K 线（day/hour/min5 一档一次请求）。
 * getFewMinLine 固定返回最近 1023 根（count 参数实测无效）——历史深度即接口上限，如实入库。
 */
export async function fetchSinaFuturesBars(opts: {
  sourceId: string
  productName?: string | null
  granularity: SinaFuturesGranularity
  signal?: AbortSignal
}): Promise<{ bars: NormalizedFuturesBar[] }> {
  const url =
    opts.granularity === 'day'
      ? `${DAILY_URL}?symbol=${opts.sourceId}`
      : `${MINLINE_URL}?symbol=${opts.sourceId}&type=${opts.granularity === 'hour' ? 60 : 5}`
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Referer: 'https://finance.sina.com.cn/' },
    ...(opts.signal ? { signal: opts.signal } : {})
  })
  if (!res.ok) throw new Error(`新浪期货 K 线 HTTP ${res.status}`)
  const bars = parseSinaFuturesKline(JSON.parse(stripSinaJsonp(await res.text())), opts)
  return { bars }
}
