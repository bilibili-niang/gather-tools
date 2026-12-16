/**
 * 华尔街见闻直播 parser（债券/宏观新闻主力）
 * 端点：GET api-one-wscn.awtmt.com/apiv1/content/lives?channel=a-stock-channel&client=pc&limit=N（S0 一轮验证）
 * 证据样本：wsc-lives.json（data.items[]，content_text 纯文本、display_time unix 秒）
 */
import { type NormalizedNews, MarketParseError, clampTitle, toNum } from './normalize'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36'

export async function fetchWscNews(limit = 20, channel = 'a-stock-channel'): Promise<any> {
  const url = `https://api-one-wscn.awtmt.com/apiv1/content/lives?channel=${channel}&client=pc&limit=${limit}`
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) })
  if (!res.ok) throw new MarketParseError(`华尔街见闻 HTTP ${res.status}`)
  return JSON.parse(new TextDecoder('utf-8').decode(Buffer.from(await res.arrayBuffer())))
}

export function parseWscLives(body: any, opts: { direction: string }): NormalizedNews[] {
  if (body?.code !== 20000) throw new MarketParseError(`华尔街见闻业务错误 code=${body?.code}（${body?.message ?? ''}）`)
  const list = body?.data?.items
  if (!Array.isArray(list)) throw new MarketParseError('华尔街见闻响应漂移：data.items 缺失')
  return list.map((it: any) => {
    const text = String(it.content_text ?? it.content ?? '').trim()
    return {
      direction: opts.direction,
      source: 'wallstreetcn',
      title: clampTitle(String(it.title || text.slice(0, 40))),
      summary: text || null,
      url: typeof it.uri === 'string' && it.uri.startsWith('http') ? it.uri : null,
      publishedAt: toNum(it.display_time) !== null ? new Date(toNum(it.display_time)! * 1000) : null,
      extra: { id: it.id ?? null }
    }
  })
}
