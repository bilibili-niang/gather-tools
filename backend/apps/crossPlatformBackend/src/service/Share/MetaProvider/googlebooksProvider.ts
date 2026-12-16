/**
 * googlebooksProvider - Google Books 书籍元数据（AI 资源类型清洗 M3，.docs/09-20 §5）
 *
 * 定位：**离线富化专用**——供 enrich.ts 对 book/comic kind 的 works 项按题名搜索补全
 * 书籍元数据（封面/作者/年份/简介）。**不进 MetaProvider.providers 注册表**：
 * Google Books volumeId 是字符串，与手动匹配链路的 externalId:number / share_film.tmdbId:BIGINT
 * 体系冲突；富化路径 volumeId 落 film.extraMeta，tmdbId 保持伪 ID。
 *
 * ⚠️ 网络现状（2026-09-20 实测）：www.googleapis.com 国内直连被墙（000）。与 Bangumi/RAWG 同款解法：
 * Cloudflare Workers 反代后 cron_config `googlebooks_config` 写 { host } 即切通，无需改代码。
 * **进程级熔断**：网络失败（超时/拒连）后 10 分钟内直接跳过调用——防被墙时爬取管线的
 * book 项逐个等满超时（enrichWorks 串行，20 项 book 合集会阻塞 5 分钟）。
 *
 * API：GET /books/v1/volumes?q=<题名>&maxResults=3&printType=books（免费无 key，限流 1000/IP/day）
 */
import { makeCronConfigHost } from './cronConfigHost'
import { buildSignedHeaders } from './proxySigner'
import { httpJson } from '@/utils/httpClient'

const OFFICIAL_HOST = 'https://www.googleapis.com'
const CONFIG_CACHE_MS = 5 * 60 * 1000
const REQUEST_TIMEOUT_MS = 15000
/** 熔断窗口：网络失败后跳过时长（反代配置好后自动恢复） */
const BREAKER_COOLDOWN_MS = 10 * 60 * 1000

/** googlebooks_config.apiKey 缓存（无 key 时官方匿名配额常被共享出口打爆，2026-09-20 实测稳定 429） */
let apiKeyCache: { value: string | null; at: number } | null = null
/** 熔断态：null=未熔断；时间戳=熔断至该时刻 */
let breakerUntil: number | null = null

// 反代域名解析收敛到共享工厂（2026-10-27 批次 3）；onConfig 顺带更新 apiKey 缓存（单次读库双缓存语义保持）
const { resolveHost } = makeCronConfigHost({
  configKey: 'googlebooks_config',
  fallbackHost: OFFICIAL_HOST,
  onConfig: (cfg) => {
    apiKeyCache = { value: cfg.apiKey ?? null, at: Date.now() }
  }
})

/** config.apiKey 缓存读取（resolveHost 刷新时同步更新）；未配置返回 null */
async function resolveApiKey(): Promise<string | null> {
  if (apiKeyCache && Date.now() - apiKeyCache.at < CONFIG_CACHE_MS) return apiKeyCache.value
  await resolveHost()
  return apiKeyCache?.value ?? null
}

/** 富化结果（与 enrich.ts ruleWorkItem 字段对齐；未命中返回 null） */
export interface GoogleBookMeta {
  /** 来源标记（2026-10-09 补：enrich 书籍 meta 统一携带 source，豆瓣/Google Books 双源归共用结构） */
  source: 'googlebooks'
  /** 书名（Google Books 规范名，可能比 works 清洗名更标准） */
  title: string
  /** 副题/原题（有则并入 originalTitle） */
  subtitle: string | null
  authors: string[]
  publisher: string | null
  /** YYYY 或 YYYY-MM-DD */
  publishedDate: string | null
  year: number | null
  /** 缩略图完整 URL（http 前缀，前端 tmdbImageUrl 原样直连） */
  posterPath: string | null
  overview: string | null
  categories: string[]
  /** Google Books 卷 id（字符串，落 extraMeta.volumeId，为未来手动跳转预留） */
  volumeId: string
}

interface VolumeInfo {
  title?: string
  subtitle?: string
  authors?: string[]
  publisher?: string
  publishedDate?: string
  description?: string
  categories?: string[]
  imageLinks?: { thumbnail?: string; smallThumbnail?: string }
}

/** 按题名搜索书籍候选（0922 T4.4：手动匹配弹窗要多选，富化只取首个——由 searchBookMeta 兼容） */
export async function searchBookCandidates(queryTitle: string, max = 5): Promise<GoogleBookMeta[]> {
  if (breakerUntil && Date.now() < breakerUntil) return []
  const host = await resolveHost()
  const qs = new URLSearchParams({ q: queryTitle, maxResults: String(Math.max(1, max)), printType: 'books' })
  const apiKey = await resolveApiKey()
  if (apiKey) qs.set('key', apiKey)
  try {
    // 传输层换 httpJson（步骤 4 弹性加固）；签名头 + Referer 透传，手写 breakerUntil 熔断保持不动
    const signedHeaders = await buildSignedHeaders('GET', host, '/books/v1/volumes', qs)
    const data = await httpJson<{ items?: Array<{ id: string; volumeInfo?: VolumeInfo }> }>(
      `${host}/books/v1/volumes?${qs.toString()}`,
      {
        headers: { ...signedHeaders, Referer: 'https://gbooks.fight4beauty.com/' },
        timeoutMs: REQUEST_TIMEOUT_MS
      }
    )
    return (data.items ?? [])
      .filter((it) => it.volumeInfo?.title)
      .map((hit) => {
        const v = hit.volumeInfo ?? {}
        const year = v.publishedDate ? Number(String(v.publishedDate).slice(0, 4)) || null : null
        return {
          source: 'googlebooks' as const,
          title: v.title ?? queryTitle,
          subtitle: v.subtitle ?? null,
          authors: v.authors ?? [],
          publisher: v.publisher ?? null,
          publishedDate: v.publishedDate ?? null,
          year,
          posterPath: v.imageLinks?.thumbnail ?? v.imageLinks?.smallThumbnail ?? null,
          overview: v.description ?? null,
          categories: v.categories ?? [],
          volumeId: hit.id
        }
      })
  } catch {
    breakerUntil = Date.now() + BREAKER_COOLDOWN_MS
    return []
  }
}

/** 按题名搜索书籍，取首个可读条目；网络/解析失败返回 null（不抛——富化是尽力而为） */
export async function searchBookMeta(queryTitle: string): Promise<GoogleBookMeta | null> {
  const cands = await searchBookCandidates(queryTitle, 3)
  return cands[0] ?? null
}
