/**
 * 基金净值/估值 parser（东财基金系）
 * - f10/lsjz 历史净值（**必须 Referer: fundf10.eastmoney.com**，S0 一轮实证）—— trade_date 主路径
 * - fundgz.1234567.com.cn 实时估值（JSONP；盘后字段为空/404 → 可读报错，§9.6 待交易时段复测）
 * 证据样本：fund-lsjz.json / fundgz-estimate.json（后者为失败形态留档）
 */
import { type NormalizedQuote, MarketParseError, parseBeijingDateTime, toNum } from './normalize'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36'

export async function fetchFundNav(code: string, pageSize = 5): Promise<any> {
  const url = `https://api.fund.eastmoney.com/f10/lsjz?fundCode=${code}&pageIndex=1&pageSize=${pageSize}`
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Referer: `http://fundf10.eastmoney.com/jjjz_${code}.html` },
    signal: AbortSignal.timeout(15000)
  })
  if (!res.ok) throw new MarketParseError(`基金净值 HTTP ${res.status}（fundCode=${code}）`)
  return JSON.parse(new TextDecoder('utf-8').decode(Buffer.from(await res.arrayBuffer())))
}

/** LSJZList[0]=最新净值日（FSRQ 日期/DWJZ 单位净值/JZZZL 日增长率%）；prevClose 取第二行 DWJZ */
export function parseFundNav(body: any, opts: { direction: string; symbol: string }): NormalizedQuote {
  const list = body?.Data?.LSJZList
  if (!Array.isArray(list) || list.length === 0) {
    throw new MarketParseError(`基金净值无数据（fundCode=${opts.symbol}）`)
  }
  const first = list[0]
  const close = toNum(first.DWJZ)
  if (!first.FSRQ || close === null) {
    throw new MarketParseError(`基金净值字段漂移：${JSON.stringify(first).slice(0, 120)}`)
  }
  return {
    direction: opts.direction,
    symbol: opts.symbol,
    symbolName: null,
    source: 'fund',
    tradeDate: String(first.FSRQ),
    open: null,
    high: null,
    low: null,
    close,
    prevClose: list.length > 1 ? toNum(list[1].DWJZ) : null,
    changePct: toNum(first.JZZZL),
    volume: null,
    turnover: null,
    extra: { ljjz: toNum(first.LJJZ) }
  }
}

export async function fetchFundGz(code: string): Promise<string> {
  const res = await fetch(`https://fundgz.1234567.com.cn/js/${code}.js?t=${Date.now()}`, {
    headers: { 'User-Agent': UA, Referer: 'https://fund.eastmoney.com/' },
    signal: AbortSignal.timeout(15000)
  })
  if (!res.ok) throw new MarketParseError(`fundgz HTTP ${res.status}（fundCode=${code}）`)
  return new TextDecoder('utf-8').decode(Buffer.from(await res.arrayBuffer()))
}

/** JSONP 形态 `jsonpgz({...});`；盘后/改版返回 HTML 404 页（见 fundgz-estimate.json 失败留档）→ 可读报错 */
export function parseFundGzText(raw: string, opts: { direction: string }): NormalizedQuote {
  const m = raw.match(/jsonpgz\((\{[\s\S]*\})\)/)
  if (!m) throw new MarketParseError(`fundgz 无估值数据（盘后或接口改版）：${raw.replace(/\s+/g, ' ').slice(0, 80)}`)
  const d = JSON.parse(m[1])
  const gsz = toNum(d.gsz)
  if (!d.fundcode || gsz === null) throw new MarketParseError(`fundgz 字段漂移：fundcode/gsz 缺失`)
  return {
    direction: opts.direction,
    symbol: String(d.fundcode),
    symbolName: d.name ?? null,
    source: 'fund',
    tradeDate: String(d.gztime ?? d.jzrq ?? '').slice(0, 10),
    open: null,
    high: null,
    low: null,
    close: gsz,
    prevClose: toNum(d.dwjz),
    changePct: toNum(d.gszzl),
    volume: null,
    turnover: null,
    extra: { gztime: d.gztime ?? null, jzrq: d.jzrq ?? null, isEstimate: true }
  }
}

/** 供上层判断估值新鲜度（gztime 与当前时间的差） */
export const gzFreshnessMinutes = (gztime: string | null | undefined): number | null => {
  const t = parseBeijingDateTime(gztime)
  return t === null ? null : Math.round((Date.now() - t.getTime()) / 60000)
}
