/**
 * googlebooksMetaProvider - Google Books 的手动匹配 Provider 适配器（0922 T4.4）
 *
 * 需求：.docs/09-22/网盘资源需求优化文档.md §12 T4.4 方案 B
 * 背景：googlebooksProvider 此前只服务 enrich.ts 的离线富化（volumeId 字符串与
 * externalId:number / share_film.tmdbId:BIGINT 体系冲突，故意不进注册表）。
 * 本适配器解决该冲突，让书籍进入手动匹配链路：
 *
 *   ID 映射：volumeId（字符串）→ FNV-1a 稳定正数哈希落 tmdbId（32 位，碰撞概率极低；
 *            万一碰撞表现为两本书同一个作品组，可接受——书籍量级数百）。
 *   详情解析：fetchDetail 只拿得到哈希，反查不出 volumeId——搜索时把完整 meta
 *             （含 volumeId）写入 tmdb_meta_cache 的 id:<hash> 键，fetchDetail 读缓存重建
 *             （弹窗「搜索→选中→绑定」是连续操作，30 天 TTL 内必命中；未命中让用户重搜）。
 *
 * volumeId 的持久化（film.extraMeta.volumeId，为 M6 手动跳转预留）不在本任务范围——
 * 手动绑定落 tmdbMeta（JSON 列）不承载 extraMeta，需要时随 M6 一起做。
 */
import type { MetaProvider, MetaSearchResult, MetaSearchResultItem } from './types'
import type { TmdbMetaColumn } from '@/schema/share/Share'
import { BusinessError } from '@behind/utils'
import pLimit from 'p-limit'
import { searchBookCandidates, type GoogleBookMeta } from './googlebooksProvider'
import { fnv1a32 } from './fnv1a'
import { metaCacheService, metaCacheKeys } from '@/service/Share/MetaCacheService'

function toSearchItem(b: GoogleBookMeta): MetaSearchResultItem {
  return {
    externalId: fnv1a32(b.volumeId),
    source: 'googlebooks',
    mediaType: 'book',
    title: b.title,
    originalTitle: b.subtitle ?? null,
    releaseDate: b.publishedDate,
    year: b.year,
    posterPath: b.posterPath,
    overview: b.overview ?? '',
    voteAverage: null,
    genres: b.categories
  }
}

/** GoogleBookMeta → 落库形态（authors/publisher/volumeId 进 overview 之外的承载：genres 存作者，originalTitle 存出版信息） */
function toMetaColumn(b: GoogleBookMeta): TmdbMetaColumn {
  const pub = [b.publisher, b.authors.join(' / ')].filter(Boolean).join(' · ')
  return {
    tmdbId: fnv1a32(b.volumeId),
    source: 'googlebooks',
    mediaType: 'book',
    title: b.title,
    originalTitle: pub || null,
    releaseDate: null,
    year: b.year,
    posterPath: b.posterPath,
    backdropPath: null,
    overview: b.overview ?? '',
    voteAverage: null,
    genres: b.authors,
    retrievedAt: new Date().toISOString()
  }
}

export const googleBooksMetaProvider: MetaProvider = {
  source: 'googlebooks',

  async search(query: string, _type, _page: number): Promise<MetaSearchResult> {
    const cands = await searchBookCandidates(query, 5)
    const items = cands.map(toSearchItem)
    // 把完整 meta（含 volumeId）写 id:<hash> 缓存键，供 fetchDetail 反查（见文件头）。
    // 必须 await：autoEnrichBySource 是「search → 立即 fetchDetail」连续调用，
    // fire-and-forget 会有竞态（详情查时缓存还没落完，实测 400「缓存已过期」）
    // 步骤 4 弹性加固：批量缓存写入套 pLimit(5)，防结果集大时并发写库挤占连接池
    const cacheLimit = pLimit(5)
    await Promise.all(
      cands.map((b) =>
        cacheLimit(() =>
          metaCacheService.put('googlebooks', metaCacheKeys.id(fnv1a32(b.volumeId)), 'book', {
            ...toMetaColumn(b),
            volumeId: b.volumeId
          } as any)
        )
      )
    )
    return { results: items, totalResults: items.length, totalPages: 1 }
  },

  async fetchDetail(externalId: number): Promise<TmdbMetaColumn> {
    const hit = await metaCacheService.get('googlebooks', metaCacheKeys.id(externalId))
    if (!hit) {
      throw new BusinessError('书籍信息缓存已过期，请重新搜索该书籍后再绑定', 400)
    }
    const { volumeId: _volumeId, ...meta } = hit as any
    return meta as TmdbMetaColumn
  }
}
