/**
 * FilmService - 三级模型（作品/影片/资源）核心服务
 *
 * 需求：.docs/09-16/资源影片作品三级模型需求.md §7.3 / §8 P1
 * 职责：
 *   1. attachShareFilms —— 运行时挂接：把一条 share 的 tmdbMeta（主绑定）+ works（内容清单）
 *      拆解为 share_film 行与 share_film_map 边（与影子迁移同语义；爬取入库/审查后调用）
 *   2. refreshFilmMeta —— 影片元数据单一事实来源刷新（只 UPDATE share_film）
 *
 * 2026-10-05 系列退役：share_series 表 DROP、系列管理 CRUD 全部移除（条目模型已全面
 * 接管，系列仅存于管理页自产自销无 C 端出口，详见 .temp/series-removal/readme.md）
 *
 * 写入边界（§7.3）：本服务由爬取管线/定时任务/管理员操作调用；
 * 审查引擎不调用（works 只写 aiReviewResult 原列）。
 */
import { Op } from 'sequelize'
import { v4 as uuidv4 } from 'uuid'
import ShareFilm, { type FilmMediaType } from '@/schema/share/ShareFilm'
import ShareFilmMap from '@/schema/share/ShareFilmMap'
import Share from '@/schema/share/Share'
import type { TmdbMetaColumn } from '@/schema/share/Share'
import { tmdbMetaService } from '@/service/Share/TmdbMetaService'
import { buildExtraMetaFromTmdbMeta } from '@/service/Share/shared/metaExtra'
import { } from '@/utils'
import seq from '@/config/db'
import { info as logInfo, warn as logWarn } from '@/config/log4j'

/** works 项（审查产物）的最小结构（与 enrich.ts 富化后形态对齐；M2 扩展非影视 kind 透传） */
interface WorkItem {
  title: string
  tmdbId?: number
  mediaType?: 'movie' | 'tv' | 'game' | 'book' | 'comic' | 'software' | 'course' | 'music' | 'other'
  seasonNumber?: number | null
  originalTitle?: string | null
  releaseDate?: string | null
  year?: number | null
  posterPath?: string | null
  backdropPath?: string | null
  overview?: string | null
  voteAverage?: number | null
  genres?: string[] | null
  source?: string
  evidence?: string | null
  /** 文件树体量摘要（非影视纯文本展示用，落 extraMeta） */
  sizeHint?: string | null
  /** 内容类型判定来源（rule/llm/领域 API；空=存量影视路径） */
  contentTypeSource?: string | null
  /** 内容类型判定置信度 0~1 */
  contentConfidence?: number | null
  /** 领域差异元数据（sizeHint/authors/volumeId 等，enrich 产出时直接透传） */
  extraMeta?: Record<string, unknown> | null
}

/** film mediaType 白名单（与 FilmMediaType 枚举对齐；白名单外落 other，不再强制 movie）。
 *  唯一事实源：enrich.ts 等消费方从这里 import（0923 步骤4 冗杂清理——双份定义合并） */
export const FILM_MEDIA_TYPES = new Set<FilmMediaType>(['movie', 'tv', 'game', 'book', 'comic', 'software', 'course', 'music', 'other'])

/** M5-3 伪 ID 收窄：这些域必须有正外部 ID，未命中（tid≤0）不建边（垃圾占位边的主要来源） */
const POSITIVE_ID_KINDS = new Set(['movie', 'tv', 'game'])

/** kind 安全透传（AI 资源类型清洗 M2：非影视按真实枚举建行，不再伪造 movie） */
export function normalizeMediaType(kind: unknown): FilmMediaType {
  const k = String(kind ?? '')
  return FILM_MEDIA_TYPES.has(k as FilmMediaType) ? (k as FilmMediaType) : 'other'
}

/** 站内伪影片 id 发号器（负数递减；进程内单调，重启后由 DB 最小值兜底） */
let pseudoSeed: number | null = null
async function nextPseudoId(): Promise<number> {
  if (pseudoSeed === null) {
    const min = (await ShareFilm.min('tmdbId', { where: { tmdbId: { [Op.lt]: 0 } } })) as number | null
    pseudoSeed = min != null ? Number(min) : 0
  }
  pseudoSeed -= 1
  return pseudoSeed
}

/** find-or-create 影片；返回 filmId。已存在时仅补 null 元数据字段（与影子迁移同策略） */
async function findOrCreateFilm(item: {
  tmdbId: number
  mediaType: 'movie' | 'tv' | 'game' | 'book' | 'comic' | 'software' | 'course' | 'music' | 'other'
  seasonNumber: number
  title: string
  originalTitle?: string | null
  releaseDate?: string | null
  year?: number | null
  posterPath?: string | null
  backdropPath?: string | null
  overview?: string | null
  voteAverage?: number | null
  genres?: string[] | null
  originCountries?: string[] | null
  collectionId?: number | null
  collectionName?: string | null
  source?: string
  contentTypeSource?: string | null
  contentConfidence?: number | null
  extraMeta?: Record<string, unknown> | null
}): Promise<string> {
  const existing = await ShareFilm.findOne({
    where: { tmdbId: item.tmdbId, mediaType: item.mediaType, seasonNumber: item.seasonNumber },
    paranoid: false
  })
  if (existing) {
    // 只补空缺，不覆盖（管理员手动绑定的元数据优先）
    const fills: Record<string, unknown> = {}
    if (!existing.title && item.title) fills.title = item.title
    if (existing.originalTitle === null && item.originalTitle) fills.originalTitle = item.originalTitle
    if (existing.posterPath === null && item.posterPath) fills.posterPath = item.posterPath
    if (existing.voteAverage === null && item.voteAverage != null) fills.voteAverage = item.voteAverage
    if (existing.overview === null && item.overview) fills.overview = item.overview
    if ((existing.genres === null || (existing.genres ?? []).length === 0) && item.genres?.length) fills.genres = item.genres
    if ((existing.originCountries === null || (existing.originCountries ?? []).length === 0) && item.originCountries?.length) fills.originCountries = item.originCountries
    // extraMeta 键级浅合并（2026-12-10 详情页需求）：credits/runtime/spokenLanguages 写进扩展位，
    // 只补缺失键——管理员人工编辑或他源写入的键不覆盖
    if (item.extraMeta && typeof item.extraMeta === 'object') {
      const current = (existing.extraMeta && typeof existing.extraMeta === 'object' ? existing.extraMeta : {}) as Record<string, unknown>
      const merged: Record<string, unknown> = { ...current }
      let changed = false
      for (const [k, v] of Object.entries(item.extraMeta)) {
        if (v === null || v === undefined || v === '') continue
        const old = merged[k]
        const oldEmpty = old === null || old === undefined || old === ''
          || (Array.isArray(old) && old.length === 0)
          || (typeof old === 'object' && !Array.isArray(old) && Object.keys(old as object).length === 0)
        if (oldEmpty) {
          merged[k] = v
          changed = true
        }
      }
      if (changed) fills.extraMeta = merged
    }
    if (existing.collectionId === null && item.collectionId != null) {
      fills.collectionId = item.collectionId
      fills.collectionName = item.collectionName ?? null
    }
    if (Object.keys(fills).length) await existing.update(fills)
    if (existing.deletedAt !== null) await existing.restore()
    return existing.id
  }
  const film = await ShareFilm.create({
    ...item,
    genres: item.genres ?? null,
    originCountries: item.originCountries ?? null
  } as any)
  return film.id
}

export default class FilmService {
  protected readonly logTag = '[FilmService]'

  // ==================== P2 读路径（系列页/归属查询；灰度期与 JSON 口径并存）====================

  async attachShareFilms(shareId: string, meta: TmdbMetaColumn | null, works: WorkItem[]): Promise<void> {
    try {
      const edges = new Map<string, { filmId: string; isPrimary: boolean; evidence: Record<string, unknown> | null }>()

      // ① 主绑定（tmdbId>0 且非 notFound）→ 整剧/整部行（season 0）
      if (meta && Number(meta.tmdbId) > 0 && !meta.notFound) {
        const filmId = await findOrCreateFilm({
          tmdbId: Number(meta.tmdbId),
          mediaType: meta.mediaType || 'movie',
          seasonNumber: 0,
          title: meta.title,
          originalTitle: meta.originalTitle ?? null,
          releaseDate: meta.releaseDate ?? null,
          year: meta.year ?? null,
          posterPath: meta.posterPath ?? null,
          backdropPath: meta.backdropPath ?? null,
          overview: meta.overview ?? null,
          voteAverage: meta.voteAverage ?? null,
          genres: meta.genres ?? null,
          originCountries: meta.originCountry ?? null,
          collectionId: meta.collectionId ?? null,
          collectionName: meta.collectionName ?? null,
          // 演职员/片长/语言（2026-12-10）：作品头行是详情页唯一数据源，必须随作品一起落
          extraMeta: buildExtraMetaFromTmdbMeta(meta),
          source: meta.source || 'tmdb'
        })
        edges.set(filmId, { filmId, isPrimary: true, evidence: null })
      }

      // ② works 项（tid=0 → 站内伪影片负数 id；M2 非影视项按真实 kind 建行，不再伪造 movie）
      // M5-3 收窄：movie/tv/game 必须携带正外部 ID（TMDB/RAWG 命中）——未命中的不再发伪 ID 占位
      //（历史低置信垃圾边的主要来源）；伪 ID 仅留给非影视域的纯文本展示行
      for (const w of works) {
        if (!w?.title) continue
        let tid = Number(w.tmdbId) || 0
        if (tid <= 0) {
          if (POSITIVE_ID_KINDS.has(normalizeMediaType(w.mediaType))) continue
          tid = await nextPseudoId()
        }
        const filmId = await findOrCreateFilm({
          tmdbId: tid,
          mediaType: normalizeMediaType(w.mediaType),
          seasonNumber: Number(w.seasonNumber) > 0 ? Number(w.seasonNumber) : 0,
          title: w.title,
          originalTitle: w.originalTitle ?? null,
          releaseDate: w.releaseDate ?? null,
          year: w.year ?? null,
          posterPath: w.posterPath ?? null,
          backdropPath: w.backdropPath ?? null,
          overview: w.overview ?? null,
          voteAverage: w.voteAverage ?? null,
          genres: Array.isArray(w.genres) ? w.genres : null,
          source: w.source || 'tmdb',
          contentTypeSource: w.contentTypeSource ?? null,
          contentConfidence: w.contentConfidence ?? null,
          // 领域差异信息走 extraMeta：enrich 产出（含 authors/volumeId/sizeHint）直接透传，否则按 sizeHint 组装
          extraMeta: w.extraMeta ?? (w.sizeHint ? { sizeHint: w.sizeHint } : null)
        })
        const existing = edges.get(filmId)
        if (existing) {
          // 与主绑定同 film：合一条边（isPrimary 保持，evidence 取 works 的）
          existing.evidence = w.evidence ? { paths: [String(w.evidence)] } : existing.evidence
        } else {
          edges.set(filmId, { filmId, isPrimary: false, evidence: w.evidence ? { paths: [String(w.evidence)] } : null })
        }
      }

      // 落边：findOrCreate 幂等；主绑定语义收敛（旧 works 边升级 isPrimary）
      for (const edge of edges.values()) {
        const [mapRow, created] = await ShareFilmMap.findOrCreate({
          where: { shareId, filmId: edge.filmId },
          defaults: {
            id: uuidv4().replace(/-/g, ''),
            shareId,
            filmId: edge.filmId,
            isPrimary: edge.isPrimary,
            evidence: edge.evidence
          } as any
        })
        if (!created && edge.isPrimary && !mapRow.isPrimary) {
          await mapRow.update({ isPrimary: true, evidence: edge.evidence ?? mapRow.evidence })
        }
      }

      // 冗余计数刷新（在线边数）
      await this.refreshOnlineCount([...edges.keys()])
    } catch (e) {
      // fire-and-forget 调用方约定：挂接失败不阻塞主流程，记录即可
      logWarn(`${this.logTag} attachShareFilms 失败 shareId=${shareId}`, { error: (e as Error).message })
    }
  }

  /** 刷新指定 film 的在线版本数（share 在线 = paranoid 默认口径 + status=0）；逐影片两段 ORM 查询（挂接为低频路径） */
  async refreshOnlineCount(filmIds: string[]): Promise<void> {
    for (const filmId of filmIds) {
      const maps = await ShareFilmMap.findAll({ where: { filmId }, attributes: ['shareId'] })
      if (!maps.length) continue
      const online = await Share.count({ where: { id: maps.map((m) => m.shareId), status: 0 } })
      await ShareFilm.update({ onlineVersionCount: online }, { where: { id: filmId } })
    }
  }

  /**
   * 批量重算在线版本数（2026-12-09 计数漂移治本）：单条 SQL 覆盖式 UPDATE，
   * 口径与 refreshOnlineCount 完全一致（share 未软删 + status=0 的边数）。
   * 管理端上架/下架、软删/恢复、硬删等写路径共用——逐影片 ORM 两段查询在 500 条批量下
   * 会挂几十秒，这里一次性算完（实测 3550 部约 2s）。
   * 注意：filmIds 必须由调用方在**删边之前**取好，硬删后边已消失、只能靠入参兜底算 0。
   */
  async refreshOnlineCountBulk(filmIds: string[]): Promise<void> {
    const uniq = [...new Set(filmIds.filter(Boolean).map(String))]
    if (!uniq.length) return
    try {
      await seq.query(
        `UPDATE share_film f SET f.onlineVersionCount = (
           SELECT COUNT(*) FROM share_film_map m
             JOIN share s ON s.id = m.shareId
            WHERE m.filmId = f.id AND s.status = 0 AND s.deletedAt IS NULL
         )
         WHERE f.id IN (?)`,
        { replacements: [uniq] }
      )
    } catch (e) {
      // 计数是列表展示/筛选的增强字段，写失败不阻塞主流程（与 refreshOnlineCount 同口径）
      logWarn(`${this.logTag} refreshOnlineCountBulk 失败 n=${uniq.length}`, { error: (e as Error).message })
    }
  }

  /** 按 share 反查受影响 film 后批量重算（上架/下架/软删/恢复等状态类写路径用；边仍在，可直接按 shareId 查） */
  async refreshOnlineCountForShares(shareIds: string[]): Promise<void> {
    const uniq = [...new Set(shareIds.filter(Boolean).map(String))]
    if (!uniq.length) return
    try {
      const maps = await ShareFilmMap.findAll({ where: { shareId: uniq }, attributes: ['filmId'], raw: true })
      const filmIds = [...new Set(maps.map((m: any) => String(m.filmId)))]
      if (filmIds.length) await this.refreshOnlineCountBulk(filmIds)
    } catch (e) {
      logWarn(`${this.logTag} refreshOnlineCountForShares 失败 n=${uniq.length}`, { error: (e as Error).message })
    }
  }

  /**
   * 解除 share 的主绑定边（unbind 用）。
   * P5-8.1：与 attachShareFilms 配对；硬删 isPrimary=true 的边（ShareFilmMap paranoid:false），
   * works 边（从 attachShareFilms 派生）保留。fire-and-forget：失败仅 logWarn，不抛出。
   */
  async detachSharePrimaryEdge(shareId: string): Promise<void> {
    try {
      const rows = await ShareFilmMap.findAll({
        where: { shareId, isPrimary: true },
        attributes: ['filmId']
      })
      if (!rows.length) return
      const filmIds = rows.map((r) => r.filmId)
      await ShareFilmMap.destroy({ where: { shareId, isPrimary: true } })
      await this.refreshOnlineCount(filmIds)
      logInfo(`${this.logTag} 解除主绑定边 shareId=${shareId} 删除=${rows.length} 条`)
    } catch (e) {
      logWarn(`${this.logTag} detachSharePrimaryEdge 失败 shareId=${shareId}`, { error: (e as Error).message })
    }
  }

  /**
   * 影片元数据刷新（G3 单一事实来源）：按 tmdbId 重拉详情，只 UPDATE share_film。
   * 同 tmdbId 的 tv 多季行共享一次详情（季行只补 season 无关字段）。
   */
  async refreshFilmMeta(tmdbIds: number[]): Promise<{ refreshed: number; failed: number }> {
    const result = { refreshed: 0, failed: 0 }
    for (const tid of tmdbIds) {
      const films = await ShareFilm.findAll({ where: { tmdbId: tid } })
      if (!films.length) continue
      const mediaType = films[0].mediaType === 'tv' ? 'tv' : 'movie'
      try {
        const detail = await tmdbMetaService.tmdbGet(`/3/${mediaType}/${tid}`, { language: 'zh-CN' }) as Record<string, any>
        const releaseDate = detail.release_date || detail.first_air_date || null
        // P4：belongs_to_collection movie+tv 都会返回，落 collectionId/collectionName（季行继承）
        const collection = detail.belongs_to_collection as { id: number; name: string } | null | undefined
        const collectionId = collection?.id ?? null
        const collectionName = collection?.name ?? null
        for (const film of films) {
          await film.update({
            title: detail.title || detail.name || film.title,
            originalTitle: detail.original_title || detail.original_name || film.originalTitle,
            releaseDate: film.seasonNumber === 0 ? releaseDate : film.releaseDate,
            year: film.seasonNumber === 0 && releaseDate ? Number(releaseDate.slice(0, 4)) : film.year,
            posterPath: detail.poster_path ?? film.posterPath,
            backdropPath: detail.backdrop_path ?? film.backdropPath,
            overview: detail.overview || film.overview,
            voteAverage: detail.vote_average ?? film.voteAverage,
            genres: Array.isArray(detail.genres) ? detail.genres.map((g: { name: string }) => g.name) : film.genres,
            originCountries: Array.isArray(detail.origin_country) ? detail.origin_country : film.originCountries,
            collectionId: collectionId ?? film.collectionId,
            collectionName: collectionName ?? film.collectionName
          })
        }
        result.refreshed += 1
      } catch (e) {
        result.failed += 1
        logWarn(`${this.logTag} 元数据刷新失败 tid=${tid}`, { error: (e as Error).message })
      }
    }
    return result
  }
}

export const filmService = new FilmService()
