/**
 * 金十数据快讯 parser（新闻兜底）
 * 端点：GET https://www.jin10.com/flash_newest.js?t=<ms>（S0 一轮验证）
 * 原始为 JS 变量赋值：`vars = [...]`（regex 提取数组体）—— fixture body 为提取后的数组（probe 预处理留档）
 */
import { type NormalizedNews, MarketParseError, clampTitle } from './normalize'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36'

export async function fetchJin10News(): Promise<string> {
  const res = await fetch(`https://www.jin10.com/flash_newest.js?t=${Date.now()}`, {
    headers: { 'User-Agent': UA },
    signal: AbortSignal.timeout(15000)
  })
  if (!res.ok) throw new MarketParseError(`金十快讯 HTTP ${res.status}`)
  return new TextDecoder('utf-8').decode(Buffer.from(await res.arrayBuffer()))
}

/** 从原始 js 文本提取数组（S0 正则：`=\s*(\[[\s\S]*\])`） */
export function parseJin10FlashJs(raw: string): any[] {
  const m = raw.match(/=\s*(\[[\s\S]*\]);?/)
  if (!m) throw new MarketParseError(`金十快讯响应漂移：未找到数组体（${raw.slice(0, 60)}`.replace(/\s+/g, ' ') + '）')
  const arr = JSON.parse(m[1])
  if (!Array.isArray(arr)) throw new MarketParseError('金十快讯数组体解析后非数组')
  return arr
}

export function parseJin10Items(items: any[], opts: { direction: string }): NormalizedNews[] {
  return items
    .filter(it => it?.data?.content)
    .map(it => ({
      direction: opts.direction,
      source: 'jin10',
      title: clampTitle(String(it.data.title || String(it.data.content).slice(0, 40))),
      summary: String(it.data.content),
      url: null,
      publishedAt: typeof it.time === 'string' ? new Date(it.time.replace(' ', 'T') + '+08:00') : null,
      extra: { id: it.id ?? null, important: it.important === 1 }
    }))
}
