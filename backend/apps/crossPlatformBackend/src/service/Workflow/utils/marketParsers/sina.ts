/**
 * 新浪行情 parser（备源2，S0 一轮验证：**必须带 Referer: https://finance.sina.com.cn**，否则 403）
 * 原始文本 GBK：`var hq_str_sh588000="科创50ETF华夏,1.337,1.326,1.327,1.350,1.324,...,2026-11-09,15:34:59,...";`
 * 列序（S0 四轮 sina-quote-raw.json 实证）：[0]名 [1]开 [2]昨收 [3]现价 [4]高 [5]低 [8]成交量(股) [9]成交额(元) [30]日期 [31]时间
 */
import { type NormalizedQuote, MarketParseError, toNum } from './normalize'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36'
export const SINA_REFERER = 'https://finance.sina.com.cn'

export async function fetchSinaQuotes(codes: string[]): Promise<string> {
  const url = `https://hq.sinajs.cn/list=${codes.join(',')}`
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Referer: SINA_REFERER },
    signal: AbortSignal.timeout(15000)
  })
  if (!res.ok) throw new MarketParseError(`新浪行情 HTTP ${res.status}（缺 Referer 时为 403）`)
  return new TextDecoder('gbk').decode(Buffer.from(await res.arrayBuffer()))
}

export function parseSinaText(raw: string, opts: { direction: string }): NormalizedQuote[] {
  const out: NormalizedQuote[] = []
  for (const m of raw.matchAll(/var hq_str_(\w+)="([^"]*)";/g)) {
    const p = m[2].split(',')
    if (p.length < 31 || !p[0]) {
      throw new MarketParseError(`新浪行情字段数漂移（${p.length} 列）：${m[2].slice(0, 60)}`)
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p[30])) throw new MarketParseError(`新浪行情日期字段漂移：${p[30]}`)
    out.push({
      direction: opts.direction,
      symbol: m[1].replace(/^(sh|sz|bj)/, ''),
      symbolName: p[0],
      source: 'sina',
      tradeDate: p[30],
      open: toNum(p[1]),
      high: toNum(p[4]),
      low: toNum(p[5]),
      close: toNum(p[3]),
      prevClose: toNum(p[2]),
      changePct:
        toNum(p[2]) !== null && toNum(p[3]) !== null && toNum(p[2])! !== 0
          ? Math.round(((toNum(p[3])! - toNum(p[2])!) / toNum(p[2])!) * 1e6) / 1e4
          : null,
      volume: toNum(p[8]),
      turnover: toNum(p[9]),
      extra: { time: p[31] ?? null }
    })
  }
  if (out.length === 0) throw new MarketParseError('新浪行情解析出 0 条（响应为空或缺 Referer 被拒）')
  return out
}
