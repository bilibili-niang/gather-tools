/**
 * tmdbProvider - TMDB 来源 Provider（2026-09-09 从 TmdbMetaService.searchTmdb 泛化迁出）
 *
 * HTTP/凭据/缓存/固定 IP 直连全部复用 TmdbMetaService.tmdbGet（单一来源），
 * 详情转落库形态复用 tmdbDetailToMeta；本文件只做搜索结果归一化。
 */
import { tmdbDetailAppendParams, tmdbDetailToMeta, tmdbMetaService } from '@/service/Share/TmdbMetaService'
import type { MetaProvider, MetaSearchResult, MetaSearchType } from './types'

export const tmdbProvider: MetaProvider = {
  source: 'tmdb',

  async search(query, type: MetaSearchType, page): Promise<MetaSearchResult> {
    // multi=TMDB 官方混合搜索（movie+tv+person），过滤掉 person 只保留影视条目
    const endpoint = type === 'multi' ? 'multi' : type
    const data = await tmdbMetaService.tmdbGet(`/3/search/${endpoint}`, {
      query,
      language: 'zh-CN',
      page: String(page)
    })

    const raw = (data.results || []) as any[]
    const results = raw
      .filter((item: any) => type !== 'multi' || item.media_type === 'movie' || item.media_type === 'tv')
      .map((item: any) => ({
        externalId: item.id,
        source: 'tmdb' as const,
        mediaType: (type === 'multi' ? item.media_type : type) as 'movie' | 'tv',
        title: item.title || item.name || '',
        originalTitle: item.original_title || item.original_name || null,
        releaseDate: item.release_date || item.first_air_date || null,
        year: item.release_date?.slice(0, 4) || item.first_air_date?.slice(0, 4) || null,
        posterPath: item.poster_path ?? null,
        overview: item.overview || '',
        voteAverage: item.vote_average ?? null,
        genres: [] // 搜索接口不返回 genres，需调详情接口补充
      }))

    return {
      results,
      totalResults: data.total_results || 0,
      totalPages: data.total_pages || 0
    }
  },

  /** TMDB 端点只认 movie/tv——game/book 走各自 Provider，不会路由到本实现（impl 参数窄于接口契约，bivariant 合法） */
  async fetchDetail(externalId, type: 'movie' | 'tv') {
    const detail = await tmdbMetaService.tmdbGet(`/3/${type}/${externalId}`, tmdbDetailAppendParams(type))
    return tmdbDetailToMeta(detail, type)
  }
}
