/**
 * 腾讯行情 parser（备源1，S0 一轮验证 3.2s 偏慢 —— marketPull 用独立更长超时）
 * 原始文本 GBK：`v_sh588000="1~科创50ETF华夏~588000~...~20261109161454~0.001~0.08~1.350~1.324~...";`
 * 列序（S0 四轮 tencent-quote-raw.json 实证）：[1]名 [2]码 [3]现价 [4]昨收 [5]今开 [6]成交量(手)
 * [30]时间YYYYMMDDHHMMSS [31]涨跌额 [32]涨跌% [33]最高 [34]最低 [37]成交额(万元)
 */
import { type NormalizedQuote, MarketParseError, toNum } from './normalize'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36'

/** 返回原始 GBK 文本（decode 在此收口，parse 保持纯函数可测） */
export async function fetchTencentQuotes(codes: string[]): Promise<string> {
  const url = `https://qt.gtimg.cn/q=${codes.join(',')}`
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) })
  if (!res.ok) throw new MarketParseError(`腾讯行情 HTTP ${res.status}`)
  return new TextDecoder('gbk').decode(Buffer.from(await res.arrayBuffer()))
}

export function parseTencentText(raw: string, opts: { direction: string }): NormalizedQuote[] {
  const out: NormalizedQuote[] = []
  for (const m of raw.matchAll(/v_(\w+)="([^"]*)"/g)) {
    const p = m[2].split('~')
    if (p.length < 38 || !p[1]) {
      throw new MarketParseError(`腾讯行情字段数漂移（${p.length} 段）：${m[2].slice(0, 60)}`)
    }
    const time = p[30]
    if (!/^\d{14}$/.test(time)) throw new MarketParseError(`腾讯行情时间字段漂移：${time}`)
    out.push({
      direction: opts.direction,
      symbol: p[2],
      symbolName: p[1],
      source: 'tencent',
      tradeDate: `${time.slice(0, 4)}-${time.slice(4, 6)}-${time.slice(6, 8)}`,
      open: toNum(p[5]),
      high: toNum(p[33]),
      low: toNum(p[34]),
      close: toNum(p[3]),
      prevClose: toNum(p[4]),
      changePct: toNum(p[32]),
      volume: toNum(p[6]) === null ? null : toNum(p[6])! * 100,
      turnover: toNum(p[37]) === null ? null : toNum(p[37])! * 10000,
      extra: { chg: toNum(p[31]) }
    })
  }
  if (out.length === 0) throw new MarketParseError('腾讯行情解析出 0 条（响应为空或格式漂移）')
  return out
}
