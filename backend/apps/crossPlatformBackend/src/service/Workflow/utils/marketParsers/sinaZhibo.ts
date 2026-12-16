/**
 * 新浪 7×24 直播 parser（新闻兜底）
 * 端点：GET zhibo.sina.com.cn/api/zhibo/feed?page=1&page_size=N&zhibo_id=152&tag_id=0&dire=f&dpc=1（S0 一轮验证）
 * 证据样本：sina-zhibo-7x24.json（result.data.feed.list[]，rich_text、create_time 北京墙钟字符串）
 */
import { type NormalizedNews, MarketParseError, clampTitle, parseBeijingDateTime } from './normalize'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36'

export async function fetchSinaZhiboNews(limit = 20): Promise<any> {
  const url = `https://zhibo.sina.com.cn/api/zhibo/feed?page=1&page_size=${limit}&zhibo_id=152&tag_id=0&dire=f&dpc=1`
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) })
  if (!res.ok) throw new MarketParseError(`新浪 7×24 HTTP ${res.status}`)
  return JSON.parse(new TextDecoder('utf-8').decode(Buffer.from(await res.arrayBuffer())))
}

export function parseSinaZhibo(body: any, opts: { direction: string }): NormalizedNews[] {
  const st = body?.result?.status
  if (st?.code !== 0) throw new MarketParseError(`新浪 7×24 业务错误 code=${st?.code}（${st?.msg ?? ''}）`)
  const list = body?.result?.data?.feed?.list
  if (!Array.isArray(list)) throw new MarketParseError('新浪 7×24 响应漂移：feed.list 缺失')
  return list
    .filter(it => it?.rich_text)
    .map(it => {
      const text = String(it.rich_text)
      const bracket = text.match(/^【(.+?)】/)
      return {
        direction: opts.direction,
        source: 'sina',
        title: clampTitle(bracket ? bracket[1] : text.slice(0, 40)),
        summary: text,
        url: typeof it.docurl === 'string' && it.docurl.startsWith('http') ? it.docurl : null,
        publishedAt: parseBeijingDateTime(it.create_time),
        extra: { id: it.id ?? null, tags: Array.isArray(it.tag) ? it.tag.map((t: any) => t?.name).filter(Boolean) : [] }
      }
    })
}
