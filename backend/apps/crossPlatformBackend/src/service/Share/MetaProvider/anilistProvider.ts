/**
 * anilistProvider - AniList 动漫元数据 Provider（2026-09-09 多来源改造新增）
 *
 * 动漫条目补源（TMDB 对 ACG 收录偏弱），与 bangumiProvider 的定位差异：
 * - AniList 国内可直连（2026-09-09 实测 graphql.anilist.co 200），当下即可用；
 *   bangumi 数据更中文化但全域被 GFW 封锁，需反代后才可用（见 bangumiProvider 头注释）
 * - 免费无 key，GraphQL；非浏览器 UA 会被拒（返回 temporarily disabled），必须带浏览器式请求头
 * - 简介为英文/罗马字（无中文），评分为 100 分制（落库换算 10 分制）
 * - 海报/横幅 s4.anilist.co 国内可直连，存完整 URL（前端 tmdbImageUrl 对 http 开头原样透传）
 */
import { detailOnlyLogger } from '@/config/log4j'
import { DESKTOP_UA } from '@/utils/httpFetch'
import { httpJson } from '@/utils/httpClient'
import type { TmdbCreditCast, TmdbCreditCrew, TmdbCredits, TmdbMetaColumn } from '@/schema/share/Share'
import { buildCredits, mapJob } from './creditAdapter'
import type { MetaProvider, MetaSearchResult, MetaSearchResultItem } from './types'

const HOST = 'https://graphql.anilist.co'
const REQUEST_TIMEOUT_MS = 15000
const SEARCH_PAGE_SIZE = 20
/** 「剧集」档对应的 AniList format 集合；「电影」= [MOVIE] */
const TV_FORMATS = ['TV', 'TV_SHORT', 'OVA', 'ONA', 'SPECIAL']
const MOVIE_FORMATS = ['MOVIE']

/** AniList 强制浏览器式请求头：无 UA 直接拒绝（temporarily disabled 假象） */
const REQUEST_HEADERS: Record<string, string> = {
  'content-type': 'application/json',
  accept: 'application/json',
  'user-agent': DESKTOP_UA,
  origin: 'https://anilist.co',
  referer: 'https://anilist.co/'
}

const MEDIA_FIELDS = `
  id
  format
  seasonYear
  title { romaji english native }
  coverImage { large }
  bannerImage
  averageScore
  genres
  startDate { year month day }
`

interface AnilistMedia {
  id: number
  format: string
  seasonYear: number | null
  title: { romaji: string | null; english: string | null; native: string | null }
  coverImage: { large: string | null } | null
  bannerImage: string | null
  averageScore: number | null
  genres: string[] | null
  startDate: { year: number | null; month: number | null; day: number | null }
  description?: string | null
  /** 片长分钟（2026-12-10 详情页需求） */
  duration?: number | null
  /** 制作人员（DETAIL_QUERY 专有；role 为 Director/Script/Music…） */
  staff?: { edges?: Array<{ role?: string | null; node?: AnilistStaffNode | null }> | null } | null
  /** 角色 + 声优（DETAIL_QUERY 专有；声优是真实演员，角色名是虚构角色名） */
  characters?: { edges?: Array<{ node?: AnilistCharacterNode | null; voiceActors?: AnilistStaffNode[] | null }> | null } | null
}

interface AnilistStaffNode {
  id?: number
  name?: { full?: string | null; native?: string | null } | null
  image?: { large?: string | null } | null
}

interface AnilistCharacterNode {
  id?: number
  name?: { full?: string | null; native?: string | null } | null
  image?: { large?: string | null } | null
}

async function graphql(query: string, variables: Record<string, unknown>): Promise<any> {
  // 传输层换 httpJson（步骤 4 弹性加固：连接池 + 超时 + 重试 + 熔断），浏览器式请求头保持不变
  const json = await httpJson<any>(HOST, {
    method: 'POST',
    headers: REQUEST_HEADERS,
    body: JSON.stringify({ query, variables }),
    timeoutMs: REQUEST_TIMEOUT_MS
  })
  if (json.errors?.length) throw new Error(`AniList GraphQL: ${JSON.stringify(json.errors[0]).slice(0, 200)}`)
  return json.data
}

/** format 归一：MOVIE → movie，其余（TV/TV_SHORT/OVA/ONA/SPECIAL）→ tv */
function detectMediaType(media: AnilistMedia): 'movie' | 'tv' {
  return media.format === 'MOVIE' ? 'movie' : 'tv'
}

function toReleaseDate(media: AnilistMedia): string | null {
  const d = media.startDate
  if (!d?.year) return null
  const mm = d.month ? String(d.month).padStart(2, '0') : null
  const dd = d.day ? String(d.day).padStart(2, '0') : null
  return [String(d.year), mm, dd].filter(Boolean).join('-')
}

/** 简介剥 HTML 标签（AniList description 含 <br>/<i> 等） */
function stripHtml(raw: string | null | undefined): string {
  return (raw || '').replace(/<[^>]+>/g, '').trim()
}

function toMeta(media: AnilistMedia, fallbackTitle = ''): TmdbMetaColumn {
  const releaseDate = toReleaseDate(media)
  return {
    tmdbId: media.id,
    source: 'anilist',
    mediaType: detectMediaType(media),
    title: media.title.english || media.title.romaji || fallbackTitle,
    originalTitle: media.title.native,
    releaseDate,
    year: media.seasonYear ?? (releaseDate ? Number(releaseDate.slice(0, 4)) : null),
    posterPath: media.coverImage?.large ?? null,
    backdropPath: media.bannerImage ?? null,
    overview: stripHtml(media.description),
    voteAverage: media.averageScore != null ? Math.round(media.averageScore) / 10 : null,
    genres: (media.genres || []).slice(0, 5),
    runtime: Number(media.duration) > 0 ? Number(media.duration) : null,
    credits: buildCreditsFromAnilist(media),
    retrievedAt: new Date().toISOString()
  }
}

/**
 * AniList → 演职员（2026-12-10，B 方案：用 AniList 自己的结构化数据，不跨源查 TMDB）
 *
 * - staff.edges（role=Director/Script/Music/Character Design…）→ crew
 * - characters.edges[].voiceActors（日配声优）→ cast；character 用角色名（不是演员名）
 * 这两类信息 TMDB 对 OVA/国漫/日番经常没收全，正是选 B 方案的原因。
 * 头像 image.large 是完整 URL，tmdbImageUrl 对 http 开头原样透传。
 */
function buildCreditsFromAnilist(media: AnilistMedia): TmdbCredits | null {
  const crew: TmdbCreditCrew[] = []
  for (const edge of media.staff?.edges ?? []) {
    const name = String(edge?.node?.name?.full ?? '').trim()
    if (!name) continue
    const mapped = mapJob('anilist', edge?.role ?? '')
    crew.push({
      id: Number(edge?.node?.id) || 0,
      name,
      job: mapped.job,
      department: mapped.department,
      profilePath: edge?.node?.image?.large ?? null
    })
  }
  const cast: TmdbCreditCast[] = [];
  (media.characters?.edges ?? []).forEach((edge, index) => {
    const va = edge?.voiceActors?.[0]
    const vaName = String(va?.name?.full ?? '').trim()
    if (!vaName) return
    cast.push({
      id: Number(va?.id) || 0,
      name: vaName,
      character: String(edge?.node?.name?.full ?? '').trim(),
      profilePath: va?.image?.large ?? null,
      order: index
    })
  })
  return buildCredits(cast, crew)
}

function toSearchItem(media: AnilistMedia): MetaSearchResultItem {
  const releaseDate = toReleaseDate(media)
  return {
    externalId: media.id,
    source: 'anilist',
    mediaType: detectMediaType(media),
    title: media.title.english || media.title.romaji || '',
    originalTitle: media.title.native,
    releaseDate,
    year: media.seasonYear ?? (releaseDate ? Number(releaseDate.slice(0, 4)) : null),
    posterPath: media.coverImage?.large ?? null,
    overview: stripHtml(media.description),
    voteAverage: media.averageScore != null ? Math.round(media.averageScore) / 10 : null,
    genres: (media.genres || []).slice(0, 5)
  }
}

const SEARCH_QUERY = `
  query ($search: String, $formats: [MediaFormat], $page: Int, $perPage: Int) {
    Page(page: $page, perPage: $perPage) {
      pageInfo { total }
      media(search: $search, type: ANIME, sort: SEARCH_MATCH, format_in: $formats, isAdult: false) {
        ${MEDIA_FIELDS}
      }
    }
  }
`

const DETAIL_QUERY = `
  query ($id: Int) {
    Media(id: $id, type: ANIME) {
      ${MEDIA_FIELDS}
      description(asHtml: false)
      duration
      staff(perPage: 20, sort: RELEVANCE) {
        edges { role node { id name { full native } image { large } } }
      }
      characters(perPage: 20, sort: [ROLE, RELEVANCE]) {
        edges {
          node { id name { full native } image { large } }
          voiceActors(language: JAPANESE) { id name { full native } image { large } }
        }
      }
    }
  }
`

export const anilistProvider: MetaProvider = {
  source: 'anilist',

  async search(query, type, page): Promise<MetaSearchResult> {
    const data = await graphql(SEARCH_QUERY, {
      search: query,
      // multi=不过滤 format（MOVIE + TV 系列全量）；movie/tv 精确过滤
      formats: type === 'movie' ? MOVIE_FORMATS : type === 'tv' ? TV_FORMATS : undefined,
      page: Math.max(1, page),
      perPage: SEARCH_PAGE_SIZE
    })
    const page_ = data?.Page
    const mediaList: AnilistMedia[] = page_?.media || []
    const total: number = page_?.pageInfo?.total || 0
    detailOnlyLogger.debug(`[anilistProvider] 搜索 "${query}" page=${page} → ${mediaList.length}/${total}`)
    return {
      results: mediaList.map(toSearchItem),
      totalResults: total,
      totalPages: Math.ceil(total / SEARCH_PAGE_SIZE)
    }
  },

  async fetchDetail(externalId, _type): Promise<TmdbMetaColumn> {
    const data = await graphql(DETAIL_QUERY, { id: externalId })
    if (!data?.Media) throw new Error(`AniList 条目不存在: id=${externalId}`)
    return toMeta(data.Media)
  }
}
