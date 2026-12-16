/**
 * doubanMetaProvider - 豆瓣多源 Provider（2026-10-09 书籍版；2026-12-10 真 ID + 影视详情重构）
 *
 * 背景（2026-12-10）：原实现只接 book suggest，且 `externalId = fnv1a32(subjectId)` 哈希落库——
 * 哈希不可逆，详情页/演职员补不了（豆瓣自己的演员、时长、语言、国家全拿不到）。
 * 本次重构：
 * 1. **身份改真实 subject id**：豆瓣 subject id 天生是数字，直接落 numeric externalId/tmdbId，
 *    详情可反查，不再依赖「搜索时写缓存、绑定时读缓存」这条易过期链路（缓存仍写，只作详情失败兜底）；
 * 2. **影视 + 书籍都接**：影视走 movie suggest 搜索 + rexxar v2 详情（演员/导演/类型/时长/语言/国家），
 *    书籍走 book suggest + rexxar v2 book 详情（作者/出版社/页数/简介）；
 * 3. 演职员映射为统一 TmdbCredits（与 TMDB/Bangumi/AniList 同口径，前端展示零改动）。
 *
 * 接口（免登录，需豆瓣 Referer；2026-12-10 沙盒实测可用）：
 * - 书籍搜索 GET https://book.douban.com/j/subject_suggest?q=<词>  → type:'b'，字段 pic/author_name
 * - 影视搜索 GET https://movie.douban.com/j/subject_suggest?q=<词> → type:'movie'|'tv'，字段 img/sub_title
 * - 详情   GET https://m.douban.com/rexxar/api/v2/{movie|tv|book}/<id>?for_mobile=1
 *   movie/tv 返回 genres/durations/countries/languages/directors/actors/intro/rating/cover_url/pubdate；
 *   book 返回 author/publisher/pages/intro/rating/cover_url
 *
 * 海报：doubanio 图床强制豆瓣 Referer（无 referer 418 / 外站 403），浏览器直挂必裂图，出口统一改写为
 * 后端代理路径 /api/share/douban-image/<图片路径>；书籍是 view/subject/<size>/public/*，
 * 影视是 view/photo/<ratio>/public/*，代理侧两种形态都放行。
 *
 * ⚠️ 非官方接口：进程级熔断（请求失败后 10 分钟跳过）——防反爬升级拖垮 searchAll 并行。
 * 熔断只作用于「搜索」（条目自动匹配走 searchAll）；手动绑定详情失败直接抛错给用户重试。
 */
import type { MetaProvider, MetaSearchResult, MetaSearchResultItem } from './types'
import type { TmdbCreditCast, TmdbCreditCrew, TmdbCredits, TmdbMetaColumn } from '@/schema/share/Share'
import { BusinessError } from '@behind/utils'
import pLimit from 'p-limit'
import { metaCacheService, metaCacheKeys } from '@/service/Share/MetaCacheService'
import { DESKTOP_UA } from '@/utils/httpFetch'
import { httpJson } from '@/utils/httpClient'
import { parseRuntimeText } from './creditAdapter'

const BOOK_SUGGEST_URL = 'https://book.douban.com/j/subject_suggest'
const FILM_SUGGEST_URL = 'https://movie.douban.com/j/subject_suggest'
const DETAIL_BASE = 'https://m.douban.com/rexxar/api/v2'
/** 搜索/详情统一 Referer（豆瓣按 Referer 判来源，缺了直接 418/403） */
const BOOK_REFERER = 'https://book.douban.com/'
const FILM_REFERER = 'https://movie.douban.com/'
const REQUEST_TIMEOUT_MS = 12000
const UA = DESKTOP_UA
/** 熔断窗口：请求失败后跳过时长（反爬风控通常分钟级解封，到点自动恢复探测） */
const BREAKER_COOLDOWN_MS = 10 * 60 * 1000

/** 熔断态：null=未熔断；时间戳=熔断至该时刻 */
let breakerUntil: number | null = null

/** 豆瓣 suggest 条目（书籍/影视两种返回形态归一后的窄投影） */
export interface DoubanSuggestEntry {
  /** 豆瓣 subject id（数字字符串，原样保留以落 numeric id） */
  id: string
  title: string
  mediaType: 'movie' | 'tv' | 'book'
  /** 书籍作者（影视 null） */
  authorName: string | null
  /** 年份（四位字符串） */
  year: string | null
  /** 封面（后端代理路径；无图 null） */
  posterPath: string | null
}

/** 豆瓣书籍归一化 meta（AI 审查上下文与书籍富化共用；enrich.ts 按 source 区分来源） */
export interface DoubanBookMeta {
  source: 'douban'
  title: string
  authors: string[]
  year: number | null
  /** 后端封面代理路径（/api/share/douban-image/...）或 null */
  posterPath: string | null
  overview: string
  /** 豆瓣 subject id 数字（溯源用） */
  doubanSubjectId: number
}

/**
 * doubanio 封面 URL → 后端代理路径（纯函数，单测覆盖）
 *
 * 两种图床路径都认：
 * - 书籍 `view/subject/<size>/public/<file>`：尺寸提升为 l 大图（代理侧无 l 变体自动回退 s）
 * - 影视 `view/photo/<ratio>/public/<file>`：ratio（s_ratio_poster 等）原样透传
 * 都不命中契约（图床改版等）返回 null——绝不透传 doubanio 原始 URL（浏览器直挂必 418 裂图）。
 */
export function doubanCoverProxyPath(picUrl: string | null | undefined): string | null {
  if (!picUrl) return null
  const subject = picUrl.match(/^https?:\/\/img\d\.doubanio\.com\/(view\/subject\/[a-z]+\/public\/[\w-]+\.(?:jpg|png|webp))$/i)
  if (subject) return `/api/share/douban-image/${subject[1].replace(/\/subject\/[a-z]+\//i, '/subject/l/')}`
  const photo = picUrl.match(/^https?:\/\/img\d\.doubanio\.com\/(view\/photo\/[a-z_]+\/public\/[\w-]+\.(?:jpg|png|webp))$/i)
  if (photo) return `/api/share/douban-image/${photo[1]}`
  return null
}

/** book.douban.com/j/subject_suggest 条目归一（只认 type='b'） */
export function parseSuggestEntry(raw: Record<string, unknown>): DoubanSuggestEntry | null {
  if (String(raw.type ?? '') !== 'b') return null
  const id = String(raw.id ?? '').trim()
  const title = String(raw.title ?? '').trim()
  if (!id || !title) return null
  const yearRaw = String(raw.year ?? '').trim()
  return {
    id,
    title,
    mediaType: 'book',
    authorName: String(raw.author_name ?? '').trim() || null,
    year: /^\d{4}$/.test(yearRaw) ? yearRaw : null,
    posterPath: doubanCoverProxyPath(String(raw.pic ?? ''))
  }
}

/** movie.douban.com/j/subject_suggest 条目归一（type=movie/tv，图字段是 img） */
export function parseFilmSuggestEntry(raw: Record<string, unknown>): DoubanSuggestEntry | null {
  const type = String(raw.type ?? '').trim()
  if (type !== 'movie' && type !== 'tv') return null
  const id = String(raw.id ?? '').trim()
  const title = String(raw.title ?? '').trim()
  if (!id || !title) return null
  const yearRaw = String(raw.year ?? '').trim()
  return {
    id,
    title,
    mediaType: type === 'tv' ? 'tv' : 'movie',
    authorName: null,
    year: /^\d{4}$/.test(yearRaw) ? yearRaw : null,
    posterPath: doubanCoverProxyPath(String(raw.img ?? ''))
  }
}

function toDoubanBookMeta(entry: DoubanSuggestEntry): DoubanBookMeta {
  return {
    source: 'douban',
    title: entry.title,
    authors: entry.authorName ? [entry.authorName] : [],
    year: entry.year ? Number(entry.year) : null,
    posterPath: entry.posterPath,
    overview: entry.authorName ?? '',
    doubanSubjectId: Number(entry.id)
  }
}

/** 搜索项：externalId = 真实 subject id（数字），不再哈希 */
function toSearchItem(entry: DoubanSuggestEntry): MetaSearchResultItem {
  return {
    externalId: Number(entry.id),
    source: 'douban',
    mediaType: entry.mediaType,
    title: entry.title,
    originalTitle: entry.authorName,
    releaseDate: entry.year,
    year: entry.year ? Number(entry.year) : null,
    posterPath: entry.posterPath,
    overview: entry.authorName ?? '',
    voteAverage: null,
    genres: []
  }
}

/** rexxar v2 详情返回（影视/书籍共用子集，未声明字段忽略） */
export interface DoubanSubjectDetail {
  id?: number
  title?: string
  original_title?: string
  year?: string
  type?: string
  genres?: string[]
  durations?: string[]
  countries?: string[]
  languages?: string[]
  directors?: Array<{ id?: number; name?: string; avatar?: string }>
  actors?: Array<{ id?: number; name?: string; avatar?: string }>
  intro?: string
  rating?: { value?: number; max?: number; count?: number } | null
  cover_url?: string
  pubdate?: string[]
  // 书籍专有
  author?: string[]
  publisher?: string
  pages?: string
}

/** 豆瓣演职员：directors → crew(Director)，actors → cast（豆瓣演员无角色名，character 留空） */
export function buildCreditsFromDouban(detail: DoubanSubjectDetail): TmdbCredits | null {
  const crew: TmdbCreditCrew[] = (detail.directors ?? [])
    .map((d) => ({
      id: Number(d?.id) || 0,
      name: String(d?.name ?? '').trim(),
      job: 'Director',
      department: 'Directing',
      profilePath: doubanCoverProxyPath(d?.avatar)
    }))
    .filter((c) => c.name)
  const cast: TmdbCreditCast[] = (detail.actors ?? [])
    .slice(0, 40)
    .map((a, i) => ({
      id: Number(a?.id) || 0,
      name: String(a?.name ?? '').trim(),
      character: '',
      profilePath: doubanCoverProxyPath(a?.avatar),
      order: i
    }))
    .filter((c) => c.name)
  if (!crew.length && !cast.length) return null
  return { cast, crew }
}

/**
 * 详情 → 落库形态（纯函数，单测覆盖）
 * 书籍不写 genres（豆瓣书籍 genres 是标签噪音），影视写 genres/countries/languages/runtime/credits。
 */
export function doubanDetailToMeta(
  detail: DoubanSubjectDetail,
  mediaType: 'movie' | 'tv' | 'book',
  fallbackTitle = ''
): TmdbMetaColumn {
  const isBook = mediaType === 'book'
  const pubdate = (detail.pubdate ?? [])[0] ?? ''
  const dateMatch = /^\d{4}(?:-\d{2})?(?:-\d{2})?/.exec(pubdate)?.[0] ?? null
  const yearNum = Number(detail.year) > 0 ? Number(detail.year) : (dateMatch ? Number(dateMatch.slice(0, 4)) : null)
  return {
    tmdbId: Number(detail.id) || 0,
    source: 'douban',
    mediaType,
    title: detail.title || fallbackTitle,
    originalTitle: isBook ? ((detail.author ?? []).join(' / ') || null) : (detail.original_title || null),
    releaseDate: dateMatch,
    year: yearNum,
    posterPath: doubanCoverProxyPath(detail.cover_url),
    backdropPath: null,
    overview: detail.intro || '',
    voteAverage: Number(detail.rating?.value) > 0 ? Number(detail.rating!.value) : null,
    genres: isBook ? [] : (detail.genres ?? []),
    originCountry: isBook ? null : ((detail.countries ?? []).length ? detail.countries! : null),
    spokenLanguages: isBook ? null : ((detail.languages ?? []).length ? detail.languages! : null),
    runtime: isBook ? null : parseRuntimeText((detail.durations ?? [])[0]),
    credits: isBook ? null : buildCreditsFromDouban(detail),
    retrievedAt: new Date().toISOString()
  }
}

async function suggest(url: string, referer: string, query: string): Promise<Array<Record<string, unknown>>> {
  const qs = new URLSearchParams({ q: query })
  // 传输层换 httpJson（步骤 4 弹性加固）；UA/Referer 透传
  const data = await httpJson<Array<Record<string, unknown>>>(`${url}?${qs.toString()}`, {
    headers: { 'User-Agent': UA, Referer: referer },
    timeoutMs: REQUEST_TIMEOUT_MS
  })
  return Array.isArray(data) ? data : []
}

/**
 * 按题名搜索豆瓣书籍，取首个命中；失败/未命中返回 null（富化/审查是尽力而为，不抛）
 * 2026-12-10 起豆瓣身份是真实 subject id，本函数仍只做「书名 → 作者/年份/封面」轻量兜底。
 */
export async function searchDoubanBookMeta(queryTitle: string): Promise<DoubanBookMeta | null> {
  if (breakerUntil && Date.now() < breakerUntil) return null
  try {
    const entries = (await suggest(BOOK_SUGGEST_URL, BOOK_REFERER, queryTitle))
      .map(parseSuggestEntry)
      .filter((it): it is DoubanSuggestEntry => !!it)
    return entries[0] ? toDoubanBookMeta(entries[0]) : null
  } catch {
    breakerUntil = Date.now() + BREAKER_COOLDOWN_MS
    return null
  }
}

/** 详情请求（按 mediaType 走 movie/tv/book 三个端点，Referer 随之切换） */
async function fetchDetailByType(externalId: number, mediaType: 'movie' | 'tv' | 'book'): Promise<DoubanSubjectDetail> {
  const referer = mediaType === 'book' ? BOOK_REFERER : FILM_REFERER
  return httpJson<DoubanSubjectDetail>(`${DETAIL_BASE}/${mediaType}/${externalId}?for_mobile=1`, {
    headers: { 'User-Agent': UA, Referer: referer, accept: 'application/json' },
    timeoutMs: REQUEST_TIMEOUT_MS
  })
}

export const doubanMetaProvider: MetaProvider = {
  source: 'douban',

  async search(query: string, type, _page: number): Promise<MetaSearchResult> {
    if (breakerUntil && Date.now() < breakerUntil) return { results: [], totalResults: 0, totalPages: 1 }
    // 端点选择：book=只查书籍；movie/tv=只查影视；multi=两个端点并发合并（books 在前）——
    // 全平台搜索（手动匹配弹窗 / 条目自动匹配）不声明类型，书籍与影视必须都能搜到，否则中文书主源丢失
    let entries: DoubanSuggestEntry[]
    try {
      if (type === 'book') {
        entries = (await suggest(BOOK_SUGGEST_URL, BOOK_REFERER, query)).map(parseSuggestEntry).filter((it): it is DoubanSuggestEntry => !!it)
      } else if (type === 'multi') {
        const [books, films] = await Promise.allSettled([
          suggest(BOOK_SUGGEST_URL, BOOK_REFERER, query),
          suggest(FILM_SUGGEST_URL, FILM_REFERER, query)
        ])
        const bookEntries = books.status === 'fulfilled' ? books.value.map(parseSuggestEntry).filter((it): it is DoubanSuggestEntry => !!it) : []
        const filmEntries = films.status === 'fulfilled' ? films.value.map(parseFilmSuggestEntry).filter((it): it is DoubanSuggestEntry => !!it) : []
        if (books.status === 'rejected' && films.status === 'rejected') throw (books.reason as Error)
        entries = [...bookEntries.slice(0, 10), ...filmEntries.slice(0, 10)]
      } else {
        entries = (await suggest(FILM_SUGGEST_URL, FILM_REFERER, query)).map(parseFilmSuggestEntry).filter((it): it is DoubanSuggestEntry => !!it)
      }
    } catch (e) {
      breakerUntil = Date.now() + BREAKER_COOLDOWN_MS
      // 单来源失败交给 searchAll 的 per-source 降级（ok:false + error 透出）
      throw new Error(`豆瓣搜索请求失败（${(e as Error).message?.slice(0, 60)}）`)
    }
    const filtered = type === 'multi' ? entries : entries.filter((e) => e.mediaType === type)
    const results = filtered.map(toSearchItem)
    // 缓存兜底：id:<真实 id>（fetchDetail 网络失败时读它；必须 await——「search → 立即 fetchDetail」连续调用）
    const cacheLimit = pLimit(5)
    await Promise.all(
      filtered.map(entry =>
        cacheLimit(async () => {
          const base: TmdbMetaColumn = {
            ...doubanDetailToMeta({ id: Number(entry.id), title: entry.title, year: entry.year ?? undefined }, entry.mediaType),
            posterPath: entry.posterPath,
            overview: entry.authorName ?? '',
            credits: null,
            runtime: null,
            spokenLanguages: null,
            originCountry: null,
            genres: []
          }
          await metaCacheService.put('douban', metaCacheKeys.id(entry.id), entry.mediaType, base as any)
        })
      )
    )
    return { results, totalResults: results.length, totalPages: 1 }
  },

  /**
   * 详情：按真实 subject id 直接打 rexxar v2（不再读哈希缓存反查）。
   * 网络失败退回搜索阶段落的 id:<realId> 基础 meta；两者都没有才抛错。
   */
  async fetchDetail(externalId: number, type): Promise<TmdbMetaColumn> {
    const mediaType: 'movie' | 'tv' | 'book' = type === 'tv' || type === 'book' ? type : 'movie'
    try {
      const detail = await fetchDetailByType(externalId, mediaType)
      const meta = doubanDetailToMeta(detail, mediaType)
      if (!meta.title) throw new Error('详情缺少标题')
      void metaCacheService.put('douban', metaCacheKeys.id(externalId), mediaType, meta as any)
      return meta
    } catch (e) {
      const hit = await metaCacheService.get('douban', metaCacheKeys.id(externalId))
      if (hit) return hit as unknown as TmdbMetaColumn
      throw new BusinessError(`豆瓣详情获取失败（${(e as Error).message?.slice(0, 60)}），请稍后重试`, 400)
    }
  }
}
