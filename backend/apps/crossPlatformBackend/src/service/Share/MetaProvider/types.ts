/**
 * MetaProvider - 影视元数据来源 Provider 契约（2026-09-09 多来源改造）
 *
 * 手动匹配从「仅 TMDB」泛化为多来源（tmdb / bangumi）：
 * 各来源实现 search + fetchDetail 两个能力，输出统一的归一化结构；
 * 落库形态复用 TmdbMetaColumn（JSON 列，source 字段区分来源，tmdbId 字段语义扩为外部平台 ID）。
 */
import type { TmdbMetaColumn, TmdbMetaSource } from '@/schema/share/Share'

/** 可搜索（可作 Provider）的来源；custom 仅落库形态（管理员自定义填写），不参与搜索 */
export type SearchableMetaSource = Exclude<TmdbMetaSource, 'custom'>

/** 归一化搜索结果项（各 Provider 统一输出，供手动匹配弹窗渲染） */
export interface MetaSearchResultItem {
  /** 外部平台 ID（TMDB id / Bangumi 条目 id） */
  externalId: number
  source: TmdbMetaSource
  mediaType: 'movie' | 'tv' | 'game' | 'book'
  title: string
  originalTitle: string | null
  releaseDate: string | null
  year: number | null
  /** 海报：TMDB 为相对路径，其他平台为完整 URL */
  posterPath: string | null
  overview: string
  voteAverage: number | null
  genres: string[]
}

export interface MetaSearchResult {
  results: MetaSearchResultItem[]
  totalResults: number
  totalPages: number
}

/**
 * 搜索类型：movie/tv 精确过滤；multi=不过滤（全平台并行搜索用，各 Provider 自行降级）；
 * book=书籍端点（2026-12-10 豆瓣双端点：豆瓣影视/书籍走不同 suggest，需由调用方声明意图）
 */
export type MetaSearchType = 'movie' | 'tv' | 'multi' | 'book'

/** 绑定详情取用的媒体类型（与手动绑定入参 ManualBindItem.mediaType 同域；影视/游戏/书籍各 Provider 各取所需） */
export type MetaDetailType = 'movie' | 'tv' | 'game' | 'book'

/** 元数据 Provider：搜索给弹窗选，详情给绑定落库 */
export interface MetaProvider {
  readonly source: TmdbMetaSource
  /** 关键词搜索；type 仅区分 movie/tv 的来源消费（Bangumi 忽略；multi=混合搜索，结果自带 mediaType） */
  search(query: string, type: MetaSearchType, page: number): Promise<MetaSearchResult>
  /** 按 ID 取详情，输出落库形态（含 source 标记；type 语义随 source——tmdb 只收 movie/tv，缓存反查型 Provider 忽略） */
  fetchDetail(externalId: number, type: MetaDetailType): Promise<TmdbMetaColumn>
}
