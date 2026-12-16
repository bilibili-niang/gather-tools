/**
 * TMDB 详情 → 落库形态的纯映射（2026-12-10 从 TmdbMetaService 抽出）
 *
 * 只依赖 schema 类型与常量，不触 DB/网络/缓存——单测可直接 import，无需起数据库。
 * TmdbMetaService/index.ts 再导出，保持既有 import 路径不变。
 */
import type { TmdbCredits, TmdbMetaColumn } from '@/schema/share/Share'

export interface TmdbDetail {
  id: number
  title?: string
  name?: string
  original_title?: string
  original_name?: string
  release_date?: string
  first_air_date?: string
  poster_path?: string | null
  backdrop_path?: string | null
  overview?: string
  vote_average?: number
  genres?: Array<{ id: number; name: string }>
  /** movie 详情自带：所属 TMDB 合集（三级模型 P1 起采集） */
  belongs_to_collection?: { id: number; name: string; poster_path?: string | null; backdrop_path?: string | null } | null
  /** 出品国家/地区 ISO 3166-1 码（CN/US/HK/KR/JP…，2026-10-15 国家筛选需求采集） */
  origin_country?: string[]
  /** 片长分钟（movie 专有；tv 用 episode_run_time） */
  runtime?: number | null
  /** 单集时长（tv 专有） */
  episode_run_time?: number[]
  /** 语言名称（zh-CN 下 name 已本地化） */
  spoken_languages?: Array<{ iso_639_1?: string; name?: string; english_name?: string }>
  /** 原始语言 ISO 639-1 */
  original_language?: string
  /** movie/tv 详情 append_to_response=credits 产物（tv 为最后一季口径） */
  credits?: { cast?: TmdbRawCreditCast[]; crew?: TmdbRawCreditCrew[] }
  /** tv 详情 append_to_response=aggregate_credits 产物（全季聚合，优先于 credits） */
  aggregate_credits?: { cast?: TmdbRawAggregateCast[]; crew?: TmdbRawCreditCrew[] }
}

interface TmdbRawCreditCast {
  id: number
  name?: string
  character?: string
  profile_path?: string | null
  order?: number
}

interface TmdbRawAggregateCast {
  id: number
  name?: string
  profile_path?: string | null
  order?: number
  roles?: Array<{ character?: string; episode_count?: number }>
}

interface TmdbRawCreditCrew {
  id: number
  name?: string
  job?: string
  department?: string
  profile_path?: string | null
}

/** 演职员只留展示价值高的职员岗位（Director/编剧/制片/摄影/配乐等） */
const KEY_CREW_JOBS = new Set([
  'Director', 'Creator', 'Writer', 'Screenplay', 'Story', 'Producer', 'Executive Producer',
  'Original Music Composer', 'Director of Photography', 'Editor'
])
/** 主演存储上限（详情页首屏展示 + 展开全部足够，避免 tmdbMeta JSON 膨胀） */
const CREDITS_CAST_LIMIT = 40
const CREDITS_CREW_LIMIT = 20

/**
 * TMDB 详情请求附加参数（2026-12-10 详情页需求）：一次请求带回演职员，不额外打接口。
 * movie 用 credits；tv 额外带 aggregate_credits（全季聚合，credits 在剧集里只是最后一季）。
 */
export function tmdbDetailAppendParams(type: 'movie' | 'tv'): Record<string, string> {
  return {
    language: 'zh-CN',
    append_to_response: type === 'tv' ? 'credits,aggregate_credits' : 'credits'
  }
}

/** TMDB 原始 credits → 落库子集（movie 与 tv.credits 共用） */
function mapCredits(
  detail: TmdbDetail
  , type: 'movie' | 'tv'
): TmdbCredits | null {
  const rawCast = (type === 'tv' && detail.aggregate_credits?.cast?.length
    ? detail.aggregate_credits.cast
    : detail.credits?.cast ?? []) as Array<TmdbRawCreditCast | TmdbRawAggregateCast>
  const rawCrew = (type === 'tv' && detail.aggregate_credits?.crew?.length
    ? detail.aggregate_credits.crew
    : detail.credits?.crew ?? []) as TmdbRawCreditCrew[]

  const cast = rawCast
    .filter((c) => c?.name)
    .slice(0, CREDITS_CAST_LIMIT)
    .map((c, i) => ({
      id: Number(c.id) || 0,
      name: String(c.name),
      character: 'character' in c
        ? String(c.character ?? '')
        : String((c as TmdbRawAggregateCast).roles?.[0]?.character ?? ''),
      profilePath: c.profile_path ?? null,
      order: Number((c as TmdbRawCreditCast).order ?? i) || i
    }))

  // 关键岗位去重（同一人可能身兼数职，按 name+job 去重）
  const seen = new Set<string>()
  const crew = rawCrew
    .filter((c) => c?.name && KEY_CREW_JOBS.has(String(c.job ?? '')))
    .filter((c) => {
      const key = `${c.name}|${c.job}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .slice(0, CREDITS_CREW_LIMIT)
    .map((c) => ({
      id: Number(c.id) || 0,
      name: String(c.name),
      job: String(c.job ?? ''),
      department: String(c.department ?? ''),
      profilePath: c.profile_path ?? null
    }))

  if (!cast.length && !crew.length) return null
  return { cast, crew }
}

/**
 * TMDB 详情响应 → 落库 TmdbMetaColumn 的字段映射（单一来源）
 *
 * 2026-09-04 工程化收敛：原在 enrichByTitle 内联 + titleMatcher.toMeta 复制两份，
 * 抽出共享；fallbackTitle 用于标题缺省（enrichByTitle 传原始标题，matcher 传空串）
 */
export function tmdbDetailToMeta(detail: TmdbDetail, type: 'movie' | 'tv', fallbackTitle = ''): TmdbMetaColumn {
  const releaseDate = detail.release_date || detail.first_air_date || null
  return {
    tmdbId: detail.id,
    source: 'tmdb',
    mediaType: type,
    title: detail.title || detail.name || fallbackTitle,
    originalTitle: detail.original_title || detail.original_name || null,
    releaseDate,
    year: releaseDate ? Number(releaseDate.slice(0, 4)) : null,
    posterPath: detail.poster_path ?? null,
    backdropPath: detail.backdrop_path ?? null,
    overview: detail.overview || '',
    voteAverage: detail.vote_average ?? null,
    genres: (detail.genres || []).map(g => g.name),
    originCountry: Array.isArray(detail.origin_country) ? detail.origin_country : null,
    // movie 详情白拿的合集归属（tv 无此字段）；供系列同步任务消费
    collectionId: detail.belongs_to_collection?.id ?? null,
    collectionName: detail.belongs_to_collection?.name ?? null,
    // 2026-12-10 详情页需求：片长/语言/演职员（append_to_response=credits 采集）
    runtime: type === 'movie'
      ? (Number(detail.runtime) > 0 ? Number(detail.runtime) : null)
      : (Number(detail.episode_run_time?.[0]) > 0 ? Number(detail.episode_run_time![0]) : null),
    spokenLanguages: Array.isArray(detail.spoken_languages)
      ? detail.spoken_languages.map((l) => String(l.name || l.english_name || '')).filter(Boolean)
      : null,
    originalLanguage: detail.original_language ?? null,
    credits: mapCredits(detail, type),
    retrievedAt: new Date().toISOString()
  }
}
