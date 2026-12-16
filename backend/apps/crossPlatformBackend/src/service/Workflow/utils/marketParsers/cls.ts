/**
 * 财联社电报 parser（科技方向新闻主力）
 * 端点定稿（S0 一/二轮）：GET https://www.cls.cn/v1/roll/get_roll_list
 * 签名算法（S0 四轮复算与 fixture 期望逐字一致 ✅）：sign = md5(sha1(按 key 排序的 query 串))
 * 证据样本：cls-v1-roll.json（data.roll_data[]，title/brief/content/ctime/id）
 */
import { createHash } from 'node:crypto'
import { type NormalizedNews, MarketParseError, clampTitle, toNum } from './normalize'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36'

/** 签名：query 串按 key 字典序拼接 → sha1 hex → md5 hex */
export const buildClsSign = (params: Record<string, string>): string => {
  const qs = Object.keys(params)
    .sort()
    .map(k => `${k}=${params[k]}`)
    .join('&')
  return createHash('md5').update(createHash('sha1').update(qs).digest('hex')).digest('hex')
}

export async function fetchClsNews(limit = 20, category = '', lastTime?: number): Promise<any> {
  const params: Record<string, string> = {
    app: 'CailianpressWeb',
    category,
    // lastTime 可选（2026-11-10 历史回填）：传历史秒级时间戳即从该时刻向前翻页
    last_time: String(lastTime ?? Math.floor(Date.now() / 1000)),
    os: 'web',
    refresh_type: '1',
    rn: String(limit),
    sv: '7.8.3'
  }
  const sign = buildClsSign(params)
  const qs =
    Object.keys(params)
      .sort()
      .map(k => `${k}=${params[k]}`)
      .join('&') + `&sign=${sign}`
  const res = await fetch(`https://www.cls.cn/v1/roll/get_roll_list?${qs}`, {
    headers: { 'User-Agent': UA },
    signal: AbortSignal.timeout(15000)
  })
  if (!res.ok) throw new MarketParseError(`财联社 HTTP ${res.status}（签名失效或反爬升级）`)
  return JSON.parse(new TextDecoder('utf-8').decode(Buffer.from(await res.arrayBuffer())))
}

export function parseClsRoll(body: any, opts: { direction: string }): NormalizedNews[] {
  if (body?.errno !== 0) throw new MarketParseError(`财联社业务错误 errno=${body?.errno}（${body?.msg ?? '无 msg'}）`)
  const list = body?.data?.roll_data
  if (!Array.isArray(list)) throw new MarketParseError('财联社响应漂移：data.roll_data 缺失')
  return list.map((it: any) => ({
    direction: opts.direction,
    source: 'cls',
    title: clampTitle(String(it.title || it.content || '').split('】')[0].replace('【', '') || it.content || ''),
    summary: it.content || it.brief || null,
    url: it.id ? `https://www.cls.cn/detail/${it.id}` : null,
    publishedAt: toNum(it.ctime) !== null ? new Date(toNum(it.ctime)! * 1000) : null,
    extra: { level: it.level ?? null, readingNum: it.reading_num ?? null }
  }))
}
