/**
 * MetaMatchService - 影视元数据手动匹配（多来源，2026-09-09）
 *
 * 2026-09-09 从 TmdbMetaService.searchTmdb/manualBindTmdb 泛化迁出：
 * 搜索/绑定按 source 路由到 MetaProvider（tmdb/bangumi），落库形态统一为 TmdbMetaColumn。
 * 自动富化链路（批量任务/WS 进度/标题匹配）仍归 TmdbMetaService，本 Service 只管手动操作。
 *
 * 2026-09-12 新增：searchAll 全来源并行搜索（手动匹配弹窗一次搜全部平台，单来源失败不炸整体）、
 * customBind 自定义匹配信息（管理员手工填写元数据直接绑定，source='custom'）。
 */
import { BusinessError } from '@behind/utils'
import pLimit from 'p-limit'
import db from '@/config/db'
import { detailOnlyLogger, info as logInfo } from '@/config/log4j'
import { metaCacheService, metaCacheKeys } from '@/service/Share/MetaCacheService'
import { metaMatchStatusOf, type TmdbMetaColumn } from '@/schema/share/Share'
import ShareItemMap from '@/schema/share/ShareItemMap'
import { invalidateWorksCache } from '@/service/Share/shared/worksCache'
import type { ItemEvidence } from '@/schema/share/ShareItem'
import ShareRepository from '@/repository/ShareRepository'
import { isBookLikeTitle } from '@/service/Share/MetaEnrichService/bookTitle'
import {
  getMetaProvider,
  isMetaSource,
  providers,
  type MetaSearchResult,
  type MetaSearchType,
  type SearchableMetaSource
} from '@/service/Share/MetaProvider'
import { shareItemService } from '@/service/Share/ItemService'
import {
  readCreditsFromExtra,
  readLanguagesFromExtra,
  readRuntimeFromExtra,
  COLLECTION_NAME_EXTRA_KEY,
  ORIGINAL_LANGUAGE_EXTRA_KEY
} from '@/service/Share/shared/metaExtra'
import { findPrimaryWorkIdByShareId } from '@/service/Share/shared/workIdentity'
import { messageService } from '@/service/Message/MessageService'

/** 单来源搜索结果（含失败状态：allSettled 容错后仍保留来源键位，前端据此渲染 tag 红点/错误提示） */
export interface MetaSourceSearchOutcome extends MetaSearchResult {
  ok: boolean
  error: string | null
}

/** 全来源并行搜索结果（键=可搜索来源，custom 不参与搜索） */
export interface MetaSearchAllResult {
  sources: Record<SearchableMetaSource, MetaSourceSearchOutcome>
}

/** 自定义匹配信息入参（title/mediaType 必填，其余选填） */
export interface CustomMetaInput {
  title: string
  /** item 化（.docs/09-22 §9.1）：与 share_item kind 九枚举对齐，支持全类型手工条目 */
  mediaType: 'movie' | 'tv' | 'game' | 'book' | 'comic' | 'software' | 'course' | 'music' | 'other'
  originalTitle?: string | null
  year?: number | null
  posterPath?: string | null
  overview?: string | null
  voteAverage?: number | null
  genres?: string[]
}

/** 手动绑定入参单元（搜索结果选中项；items[0]=主匹配=资源身份断言，其余=附加作品边） */
export interface ManualBindItem {
  source?: SearchableMetaSource
  externalId: number
  mediaType: 'movie' | 'tv' | 'game' | 'book'
}

/**
 * TMDB 重匹配字段勾选（2026-12-04）：未列出的字段一律保持原值，列出的字段按新值覆盖。
 * - item：share_item 字段（标题/季号/外部ID/元数据等，具体白名单由 ItemService.replaceItemFields 收口）
 * - edge：share_item_map 的 evidence / contentConfidence / status
 * - share：share 的 tmdbMeta / manualMatch / title
 */
export interface RebindFieldMask {
  item?: string[]
  edge?: string[]
  share?: string[]
}

/** 逐条边的替换值（前端按用户勾选传入；edgeId 必须属于当前 shareId） */
export interface RebindEdgePatch {
  edgeId: string
  /** 该边所属资源（前端 identify 已返回，用于多资源提交时分组；后端仍会二次校验） */
  shareId?: string
  evidence?: ItemEvidence | null
  contentConfidence?: number | null
  status?: number
}

export interface RebindOptions {
  /** 是否摘除选中集合之外的全部归属边（默认 false，必须用户显式确认） */
  purgeForeignWorks?: boolean
  /** 是否把 manualMatch 置 true（默认 false；置 true 后自动富化链路全部跳过） */
  manualMatch?: boolean
  /** 是否把 manualMatch 清为 false（默认 false；P3 批量强制重匹配用，解锁误绑资源让自动富化恢复生效）。
   *  与 manualMatch 同时为 true 时以 manualMatch 优先（锁定优先，避免误解锁）；需 fieldMask.share 含 manualMatch。 */
  clearManualMatch?: boolean
  /** 是否把 share.title 改成 meta.title（默认 false，保留原始资源标题） */
  overwriteShareTitle?: boolean
  /** 逐条边替换值（仅 fieldMask.edge 中列出的字段生效） */
  edgePatches?: RebindEdgePatch[]
  /** 审计：触发人 / 用户确认后的搜索词 */
  operatorId?: string
  searchQuery?: string
}

/** 审计快照：只记录身份相关字段，不把整个 tmdbMeta JSON 灌进 app_log */
export interface RebindAuditSnapshot {
  shareId: string
  title: string
  manualMatch: boolean
  metaTitle: string | null
  metaId: number | string | null
}

/**
 * 从变更前快照 + 本次勾选推导变更后快照（纯函数，导出供单测）。
 * 口径与 rebindWithMask 事务内实际写入一致：只有 tmdbMeta 勾选才换主绑定身份，
 * title / manualMatch 分别由 overwriteShareTitle / manualMatch 选项 + shareMask 双重门控。
 */
export function buildRebindAuditAfter(
  before: RebindAuditSnapshot[],
  meta: TmdbMetaColumn,
  fieldMask: RebindFieldMask,
  options: Pick<RebindOptions, 'manualMatch' | 'clearManualMatch' | 'overwriteShareTitle'>
): RebindAuditSnapshot[] {
  const shareMask = fieldMask.share ?? []
  const replaceMeta = shareMask.includes('tmdbMeta')
  const overwriteTitle = Boolean(options.overwriteShareTitle && shareMask.includes('title'))
  const setManual = Boolean(options.manualMatch && shareMask.includes('manualMatch'))
  const clearManual = Boolean(options.clearManualMatch && shareMask.includes('manualMatch') && !setManual)
  return before.map(b => ({
    shareId: b.shareId,
    title: overwriteTitle ? String(meta.title ?? '') : b.title,
    manualMatch: setManual ? true : clearManual ? false : b.manualMatch,
    metaTitle: replaceMeta ? String(meta.title ?? '') : b.metaTitle,
    metaId: replaceMeta ? (meta.tmdbId ?? null) : b.metaId
  }))
}

/**
 * 重匹配是否需要摘除旧作品归属边（纯函数，导出供单测）。
 * 换主绑定（replaceMeta）= 产品层「把这个资源迁移到所选作品」→ 必须摘全旧边（含 evidence 富化边），
 * 否则旧作品残留成空壳卡（详情页已迁走、首页仍显示）。仅改附加字段时不 purge；
 * purgeForeignWorks 可作附加开关强制触发（兼容未换主绑定也要 purge 的调用方）。
 */
export function shouldPurgeOnRebind(replaceMeta: boolean, purgeForeignWorks?: boolean): boolean {
  return replaceMeta || purgeForeignWorks === true
}

/** meta.source → item.externalSource（与 ItemService.toExternalSource 同口径） */
function toItemExternalSource(source: string | null | undefined): string {
  return source === 'game' ? 'rawg' : String(source ?? 'none')
}

/** 由 TMDB 详情构造 item 覆盖 patch（只放 fieldMask.item 明确勾选的字段；导出供单测） */
export function buildRebindItemPatch(meta: TmdbMetaColumn, mask: readonly string[]): Record<string, unknown> {
  const has = (k: string) => mask.includes(k)
  const patch: Record<string, unknown> = {}
  if (has('title')) patch.title = meta.title
  if (has('kind')) patch.kind = meta.mediaType || 'movie'
  if (has('seasonNumber')) patch.seasonNumber = 0
  if (has('externalSource')) patch.externalSource = toItemExternalSource(meta.source)
  if (has('externalId')) patch.externalId = Number(meta.tmdbId) > 0 ? String(meta.tmdbId) : ''
  if (has('originalTitle')) patch.originalTitle = meta.originalTitle ?? null
  if (has('year')) patch.year = meta.year ?? null
  if (has('releaseDate')) patch.releaseDate = meta.releaseDate ?? null
  if (has('posterPath')) patch.posterPath = meta.posterPath ?? null
  if (has('overview')) patch.overview = meta.overview ?? null
  if (has('voteAverage')) patch.voteAverage = meta.voteAverage ?? null
  if (has('genres')) patch.genres = Array.isArray(meta.genres) ? meta.genres : null
  if (has('matchStatus')) patch.matchStatus = 'matched'
  if (has('matchConfidence')) patch.matchConfidence = 0.9
  return patch
}

/** 条目外部来源（externalSource）→ 手动绑定 meta source（2026-10-09 去手工映射表：
 *  rawg 即游戏 provider 'game' 在 item 侧的拼写，其余来源与注册表键恒等——新来源注册即生效） */
function externalSourceToMetaSource(externalSource: string): SearchableMetaSource | undefined {
  if (externalSource === 'rawg') return 'game'
  return isMetaSource(externalSource) ? (externalSource as SearchableMetaSource) : undefined
}

/** 可作为外部来源主绑定的条目 kind（fetchDetail 的平台端点约束；custom 分支不受限） */
const PRIMARY_BINDABLE_KINDS = ['movie', 'tv', 'game', 'book']

export default class MetaMatchService {
  private shareRepo = new ShareRepository()

  /** 搜索影视条目（管理端手动匹配弹窗用，来源可选；type 放行 multi=0922 T4.2，Provider 侧各自消费） */
  async search(
    query: string,
    type: MetaSearchType,
    page = 1,
    source: SearchableMetaSource = 'tmdb'
  ): Promise<MetaSearchResult> {
    if (!query.trim()) throw new BusinessError('请提供搜索关键词', 400)
    return getMetaProvider(source).search(query, type, page)
  }

  /** 全来源并行搜索（手动匹配弹窗 2026-09-12 改版：不再指定来源/类型，一次搜全部平台） */
  async searchAll(query: string, page = 1): Promise<MetaSearchAllResult> {
    if (!query.trim()) throw new BusinessError('请提供搜索关键词', 400)
    const keyword = query.trim()
    const sourceKeys = Object.keys(providers) as SearchableMetaSource[]

    // 步骤 4 弹性加固：p-limit(4) 控制同时打外的源数量——单源被墙/超时不再占满出口连接，
    // 慢源与快源交错排队，整体延迟更平稳（单源失败仍由 allSettled 逐源降级）
    const limit = pLimit(4)
    const settled = await Promise.allSettled(
      sourceKeys.map(source => limit(() => getMetaProvider(source).search(keyword, 'multi', page)))
    )

    const result = {} as MetaSearchAllResult['sources']
    sourceKeys.forEach((source, i) => {
      const outcome = settled[i]
      if (outcome.status === 'fulfilled') {
        result[source] = { ...outcome.value, ok: true, error: null }
      } else {
        // 单来源失败只降级该来源（如 bangumi 未配反代），不让整体搜索报错
        const error = outcome.reason instanceof Error ? outcome.reason.message : String(outcome.reason)
        detailOnlyLogger.warn(`[MetaMatchService] 全平台搜索 ${source} 失败: ${error.slice(0, 200)}`)
        result[source] = { results: [], totalResults: 0, totalPages: 0, ok: false, error }
      }
    })
    return { sources: result }
  }

  /**
   * 指定来源自动刮削（2026-09-13）：资源标题在该来源搜索，取首个结果绑定。
   * 与 manualBind 的差异：不标记 manualMatch——仍属自动链路，后续批量任务可覆盖；
   * TMDB 来源不走此方法（enrichShareNow 有更精细的标题匹配），此处服务 anilist/bangumi/豆瓣等。
   */
  async autoEnrichBySource(shareId: string, source: SearchableMetaSource): Promise<TmdbMetaColumn> {
    const share = await this.shareRepo.findById(shareId)
    if (!share) throw new BusinessError('分享不存在', 404)
    if ((share as any).manualMatch) {
      throw new BusinessError('该资源已手动匹配影视信息，请先解除绑定后再操作', 400)
    }
    const title = ((share as any).title || (share as any).fileTree?.tree?.name || '').trim()
    if (!title) throw new BusinessError('资源无标题，无法自动刮削', 400)

    const result = await getMetaProvider(source).search(title, 'multi', 1)
    // 来源定位的媒体类型：googlebooks 只出书籍；douban 2026-12-10 影视/书籍双端点——
    // 按资源标题形态择向（书名号/电子书格式等书籍特征 → 书，否则影视），避免「书籍资源被绑成电影」
    // bangumi 2026-10-09 放开书籍类型后搜索混入书籍条目，影视向刮削必须跳过（否则书会绑上影视资源）
    const wantBook = source === 'googlebooks' || (source === 'douban' && isBookLikeTitle(title))
    const first = result.results.find(r => (wantBook ? r.mediaType === 'book' : r.mediaType !== 'book'))
    if (!first) {
      throw new BusinessError(`来源 ${source} 未找到「${title}」的匹配结果，可改用手动匹配挑选`, 404)
    }

    const meta = await getMetaProvider(source).fetchDetail(first.externalId, first.mediaType)
    await this.shareRepo.update(shareId, { tmdbMeta: meta, metaMatchStatus: metaMatchStatusOf(meta) })
    detailOnlyLogger.info(
      `[MetaMatchService] 自动刮削 ${shareId.slice(0, 8)} "${title}" → ${meta.title}(${meta.year}) source=${source} id=${first.externalId}`
    )
    // item 化（.docs/09-22 步骤4，D4）：绑定后镜像修正 share_item 主绑定行（tmdbMeta 照写）
    await shareItemService.syncShareItems(shareId, meta, [])
    return meta
  }

  /** 手动绑定入参单元（搜索结果选中项；2026-10-03 多选：items[0]=主匹配=资源身份断言，其余=附加作品边） */
  async manualBind(
    shareId: string,
    items: ManualBindItem[],
    options?: { purgeForeignWorks?: boolean }
  ): Promise<TmdbMetaColumn> {
    if (!items.length) throw new BusinessError('请至少选择一个匹配结果', 400)
    // 外部平台详情先取齐（任一失败整体失败，不产生半截写库），写库阶段纯本地。
    // 每批 3 个并发：TMDB 反代对高并发限流排队，8+ 并行会让队尾单请求越过 15s 超时
    const metas: TmdbMetaColumn[] = []
    for (let i = 0; i < items.length; i += 3) {
      const batch = items.slice(i, i + 3)
      const batchMetas = await Promise.all(
        batch.map(item =>
          getMetaProvider(item.source ?? 'tmdb').fetchDetail(item.externalId, item.mediaType)
        )
      )
      metas.push(...batchMetas)
    }
    const [meta, ...restMetas] = metas

    // 主匹配：更新 share 记录（设置 manualMatch=true；手动标记统一走列，不再写 tmdbMeta.manualMatch）
    // 同步纠正资源标题：手动绑定是管理员对资源主身份的人工断言（爬虫入库标题可能抓错），
    // 且系统没有独立的标题编辑接口——绑定后标题跟随元数据，列表/详情/SEO 一并纠正
    const affected = await this.shareRepo.update(shareId, {
      tmdbMeta: meta,
      manualMatch: true,
      title: meta.title,
      metaMatchStatus: metaMatchStatusOf(meta)
    })
    if (!affected) throw new BusinessError('分享不存在', 404)

    // 手动重绑 = 推翻旧识别：写库目标为 share_item；跨条目重绑的旧主绑定边由
    //    upsertPrimaryItem 的替换语义摘除（0926：否则资源同时挂在两个作品组，重绑看似没生效）
    // 0922 T5.3：重绑 = 人工推翻旧识别，失效该外部 ID 与旧标题的缓存键，迫使下次自动刮削回源
    void metaCacheService.invalidate(items[0].source ?? 'tmdb', metaCacheKeys.id(items[0].externalId))
    void metaCacheService.invalidate(items[0].source ?? 'tmdb', metaCacheKeys.query(meta.title))
    detailOnlyLogger.info(
      `[MetaMatchService] 手动绑定 ${shareId.slice(0, 8)} → ${meta.title}(${meta.year}) source=${items[0].source ?? 'tmdb'} id=${items[0].externalId} 附加=${restMetas.length}`
    )
    // item 化（0924 自测补漏）：手动绑定同样必须写 share_item 主绑定行——
    // 首页只展示 item，漏写则手动绑定的资源在首页不可见
    const primaryItemId = await shareItemService.syncShareItems(shareId, meta, [])
    // 附加选中项（多选合集场景）：逐条挂手动断言边（evidence.manual=true）
    const manualItemIds = await shareItemService.upsertManualWorkItems(shareId, restMetas)
    // purge（0926）：保留本次选中集合（主匹配+附加），移除其它全部归属边——
    // 管理员判定历史识别为误配时使用；合集资源要保留额外挂接则不传
    if (options?.purgeForeignWorks && primaryItemId) {
      await shareItemService.purgeForeignWorkEdges(shareId, [primaryItemId, ...manualItemIds])
    }
    return meta
  }

  /**
   * TMDB 重匹配：按用户勾选的字段写入（2026-12-04）。
   *
   * 与 manualBind 的差异：
   *   - manualBind 整块覆盖 tmdbMeta / 强制改 share.title / 强制 manualMatch=true，本方法全部由 fieldMask 决定
   *   - 外部详情拉取在事务外；本地写（share / item / edge / purge）包在一个事务里，失败整体回滚
   *   - 提交后才失效缓存，避免回滚后缓存被误清
   *
   * 注意：LLM 识别的 query 只用于前端搜索，最终 TMDB ID 由调用方从真实搜索结果里勾选后传入 items。
   */
  async rebindWithMask(
    shareIds: string[],
    items: ManualBindItem[],
    fieldMask: RebindFieldMask,
    options: RebindOptions = {}
  ): Promise<{
    shareIds: string[]
    metas: Array<TmdbMetaColumn | null>
    primaryItemIds: string[]
    changedEdges: number
  }> {
    if (!items.length) throw new BusinessError('请至少选择一个匹配结果', 400)
    const ids = [...new Set(shareIds.filter(Boolean))]
    if (!ids.length) throw new BusinessError('请选择要重匹配的资源', 400)
    if (ids.length > 200) throw new BusinessError('单次最多重匹配 200 个资源', 400)

    // 1. 外部详情先取齐（与 manualBind 同口径：3 并发防 TMDB 反代限流），事务外完成
    const metas: TmdbMetaColumn[] = []
    for (let i = 0; i < items.length; i += 3) {
      const batch = items.slice(i, i + 3)
      const batchMetas = await Promise.all(
        batch.map(item =>
          getMetaProvider(item.source ?? 'tmdb').fetchDetail(item.externalId, item.mediaType)
        )
      )
      metas.push(...batchMetas)
    }
    const [meta, ...restMetas] = metas
    const shareMask = fieldMask.share ?? []
    const replaceMeta = shareMask.includes('tmdbMeta')
    const edgeMask = fieldMask.edge ?? []

    // 审计快照（P2）：记录变更前的主绑定身份字段，事务提交后才落日志——
    // 只取身份相关字段而非整个 tmdbMeta JSON，避免审计日志灌入大对象；回滚则整批丢弃
    const auditBefore: RebindAuditSnapshot[] = []

    // 2. 所有资源的本地写包在一个事务里：任一失败整体回滚（含多资源之间的边摘除）
    const result = await db.transaction(async t => {
      const primaryItemIds: string[] = []
      const appliedMetas: Array<TmdbMetaColumn | null> = []
      let changedEdges = 0

      for (const sid of ids) {
        const share = await (db.models.Share as any).findOne({
          where: { id: sid },
          transaction: t,
          lock: (t as any).LOCK?.UPDATE
        })
        if (!share) throw new BusinessError('分享不存在', 404)
        const oldMeta = (share.tmdbMeta ?? null) as TmdbMetaColumn | null
        const newMeta = replaceMeta ? ({ ...(oldMeta ?? {}), ...meta } as TmdbMetaColumn) : oldMeta
        appliedMetas.push(newMeta)
        auditBefore.push({
          shareId: sid,
          title: String(share.title ?? ''),
          manualMatch: share.manualMatch === true || share.manualMatch === 1,
          metaTitle: oldMeta?.title ?? null,
          metaId: oldMeta?.tmdbId ?? null
        })

        // 旧作品身份快照：重绑前先从资源主绑定边取 workId，作为新条目的身份继承源。
        // 这样 t: → e: 换键时作品 id 恒定，URL/收藏不失效（2026-12-10 身份不可变改造）。
        const inheritedWorkId = replaceMeta
          ? await findPrimaryWorkIdByShareId(sid, { transaction: t })
          : null

        await shareItemService.replaceShareBinding(
          sid,
          {
            ...(replaceMeta ? { tmdbMeta: newMeta } : {}),
            ...(options.manualMatch && shareMask.includes('manualMatch') ? { manualMatch: true } : {}),
            ...(options.clearManualMatch && !options.manualMatch && shareMask.includes('manualMatch') ? { manualMatch: false } : {}),
            ...(options.overwriteShareTitle && shareMask.includes('title') ? { title: meta.title } : {})
          },
          { transaction: t }
        )

        // 主绑定条目 + 镜像边：只有替换 tmdbMeta 才重绑；仅勾选附加字段时不改变资源主身份
        let primaryItemId: string | null = null
        if (replaceMeta) {
          primaryItemId = await shareItemService.upsertPrimaryItem(sid, newMeta, {
            transaction: t,
            ...(inheritedWorkId ? { preferredWorkId: inheritedWorkId } : {})
          })
          if (primaryItemId) primaryItemIds.push(primaryItemId)
          const itemMask = fieldMask.item ?? []
          if (primaryItemId && itemMask.length) {
            await shareItemService.replaceItemFields(
              primaryItemId,
              buildRebindItemPatch(meta, itemMask),
              { transaction: t }
            )
          }
        }

        const manualItemIds = replaceMeta
          ? await shareItemService.upsertManualWorkItems(sid, restMetas, { transaction: t })
          : []

        // 逐条边替换：edgeId 必须属于当前资源，防止跨资源篡改
        for (const ep of options.edgePatches ?? []) {
          if (ep.shareId && ep.shareId !== sid) continue
          const edge = await ShareItemMap.findOne({
            where: { id: ep.edgeId, shareId: sid },
            attributes: ['id'],
            transaction: t
          })
          if (!edge) throw new BusinessError(`绑定边 ${ep.edgeId} 不属于资源 ${sid.slice(0, 8)}`, 400)
          const patch: {
            evidence?: ItemEvidence | null
            contentConfidence?: number | null
            status?: number
          } = {}
          if (edgeMask.includes('evidence')) patch.evidence = ep.evidence ?? null
          if (edgeMask.includes('contentConfidence')) patch.contentConfidence = ep.contentConfidence ?? null
          if (edgeMask.includes('status')) patch.status = ep.status ?? 0
          if (Object.keys(patch).length) {
            await shareItemService.replaceEdgeFields(ep.edgeId, patch, { transaction: t })
            changedEdges++
          }
        }

        // 换主绑定即「把资源迁移到所选作品」，默认摘掉本次选中集合外的全部归属边（含 evidence 边），
        // 否则旧作品残留成空壳卡（详情页已迁走、首页仍显示大小）。保留本次主 item + 附加 items。
        if (primaryItemId && shouldPurgeOnRebind(replaceMeta, options.purgeForeignWorks)) {
          await shareItemService.purgeForeignWorkEdges(
            sid,
            [primaryItemId, ...manualItemIds],
            { transaction: t }
          )
        }

        // 只改条目、未替换主绑定（2026-12-09 语义修复）：条目证据变了但 tmdbMeta 按勾选保持不动，
        // 状态必须按新证据重算——否则会出现「条目已匹配到图书、刮削状态仍显示查无」。
        // writeBackMeta=false：尊重操作者的字段勾选，只修状态不擅自覆盖主绑定。
        if (!replaceMeta) {
          await shareItemService.recomputeShareMetaStatus(sid, { transaction: t, writeBackMeta: false })
        }
      }

      return { primaryItemIds, appliedMetas, changedEdges }
    })

    // 3. 提交后再失效缓存（与 manualBind 的 fire-and-forget 同口径）
    const source = items[0].source ?? 'tmdb'
    void metaCacheService.invalidate(source, metaCacheKeys.id(items[0].externalId))
    void metaCacheService.invalidate(source, metaCacheKeys.query(meta.title))
    invalidateWorksCache()

    detailOnlyLogger.info(
      `[MetaMatchService] TMDB 重匹配 ${ids.length} 个资源 → ${meta.title} ` +
      `mask=${JSON.stringify(fieldMask)} 主条目=${result.primaryItemIds.length} 边=${result.changedEdges} ` +
      `operator=${options.operatorId ?? '-'} query=${options.searchQuery ?? '-'}`
    )

    // 审计留痕（P2）：logInfo 挂 dbLog appender，结构化 before/after 落库可追溯；
    // 事务已提交才写——失败不影响已落库的重匹配结果（审计是旁路，不能反向打断主流程）
    const overwriteTitle = Boolean(options.overwriteShareTitle && shareMask.includes('title'))
    const setManual = Boolean(options.manualMatch && shareMask.includes('manualMatch'))
    const auditAfter = buildRebindAuditAfter(auditBefore, meta, fieldMask, options)
    try {
      logInfo(
        `[MetaRebind] ${JSON.stringify({
          operator: options.operatorId ?? null,
          query: options.searchQuery ?? null,
          selected: items.map(i => ({ source: i.source ?? 'tmdb', externalId: i.externalId, mediaType: i.mediaType })),
          fieldMask,
          options: {
            purgeForeignWorks: Boolean(options.purgeForeignWorks),
            manualMatch: setManual,
            overwriteShareTitle: overwriteTitle
          },
          before: auditBefore,
          after: auditAfter,
          changedEdges: result.changedEdges,
          primaryItemIds: result.primaryItemIds
        })}`
      )
    } catch (auditErr: any) {
      detailOnlyLogger.warn(`[MetaRebind] 审计日志写入失败（不影响重匹配结果）: ${auditErr?.message || auditErr}`)
    }

    // 消息盒子回执（P2）：同步操作也发一条 success 回执，管理员铃铛可查历史；
    // notifyTaskEvent 内部已吞掉落库异常，此处再包 try 防 WS/意外错误打断返回
    if (options.operatorId) {
      try {
        void messageService.notifyTaskEvent({
          userId: options.operatorId,
          type: 'meta-rebind',
          level: 'success',
          title: 'TMDB 重匹配完成',
          content: `${meta.title ?? '未知片名'}：已更新 ${ids.length} 个资源，主条目 ${result.primaryItemIds.length} 个，绑定边 ${result.changedEdges} 条${options.searchQuery ? `（搜索词：${options.searchQuery}）` : ''}`
        })
      } catch (msgErr: any) {
        detailOnlyLogger.warn(`[MetaRebind] 消息回执失败（不影响重匹配结果）: ${msgErr?.message || msgErr}`)
      }
    }
    return {
      shareIds: ids,
      metas: result.appliedMetas,
      primaryItemIds: result.primaryItemIds,
      changedEdges: result.changedEdges
    }
  }

  /**
   * 把资源已挂载的条目设为主绑定（2026-10-03 手动匹配弹窗「设为主绑定」）：
   * 人工断言资源主身份为该条目——写 tmdbMeta/manualMatch/标题跟随，**不动任何边**
   * （目标条目已挂边，isPrimary 由 adminDetail 按条目键判定，无需镜像行）。
   *
   * 2026-12-15 超时根治：旧实现对所有非 custom 条目无条件 fetchDetail 回源（TMDB 等外部源
   * 慢/不通时单请求卡 32~64s，本地 dev 到 TMDB 不通直接复现）。设主绑定语义是"断言已挂载
   * 条目"，条目行本就是当初从 meta 落库的完整元数据，故元数据齐全时直接用条目行重建 meta
   * 本地断言（零外部请求）；仅条目稀疏（未富化占位）才回退回源 manualBind 保证质量。
   * custom 条目行即完整元数据，同样走本地断言；无外部来源（t: 标题键）不支持。
   */
  async setPrimaryByItem(shareId: string, itemId: string): Promise<TmdbMetaColumn> {
    const item = await shareItemService.getItemWithEdge(shareId, itemId)
    if (!item) throw new BusinessError('条目不存在或未挂载在该资源下', 404)

    const isCustom = item.externalSource === 'custom' && !!item.externalId
    // 外部来源可映射 + kind 可绑定，才考虑回源路径；custom 不受此限
    const source = externalSourceToMetaSource(item.externalSource)
    const externalId = Number(item.externalId)
    const canBindExternal = !!source && !!externalId && PRIMARY_BINDABLE_KINDS.includes(String(item.kind))
    if (!isCustom && !canBindExternal) {
      throw new BusinessError('该条目无外部来源（未匹配到平台条目），暂不支持设为主绑定', 400)
    }

    // 元数据齐全判定：海报 + 简介 + 评分三者齐备即视为已富化条目（AI 识别/历史绑定的落库形态），
    // 且 externalId 必须是纯数字串——isPrimaryItemRow 用 String(meta.tmdbId) 与条目 externalId 比对，
    // 非数字串（字母 ID）重建会导致主绑定判定失效，这类条目回退回源由 provider 生成数字 ID。
    // 这类条目直接由条目行重建 meta，避免任何外部请求——设主绑定本就不要求"最新详情"。
    const rowComplete =
      !!item.posterPath && !!item.overview && item.voteAverage != null && Number(item.voteAverage) > 0 &&
      /^\d+$/.test(String(item.externalId ?? ''))
    if (isCustom || rowComplete) {
      const meta = this.metaFromItemRow(item, isCustom)
      const affected = await this.shareRepo.update(shareId, {
        tmdbMeta: meta,
        manualMatch: true,
        title: meta.title,
        metaMatchStatus: metaMatchStatusOf(meta)
      })
      if (!affected) throw new BusinessError('分享不存在', 404)
      detailOnlyLogger.info(
        `[MetaMatchService] 设主绑定(本地断言) ${shareId.slice(0, 8)} → ${meta.title}(${meta.year}) source=${meta.source} 回源=否`
      )
      return meta
    }

    // 条目元数据稀疏（未富化占位）：回退原手动绑定管线回源拉全量详情，保证主绑定数据质量。
    // purge=false，设主绑定不清理其它作品关联。
    detailOnlyLogger.info(
      `[MetaMatchService] 设主绑定(回源) ${shareId.slice(0, 8)} → ${item.title} source=${item.externalSource} 条目元数据稀疏`
    )
    return this.manualBind(
      shareId,
      [{ source: source!, externalId, mediaType: item.kind as 'movie' | 'tv' | 'game' | 'book' }],
      { purgeForeignWorks: false }
    )
  }

  /**
   * 条目行（share_item）→ TmdbMetaColumn：字段与 customBind / buildExtraMetaFromTmdbMeta 同源。
   * extraMeta 存有 credits/runtime/collectionName/spokenLanguages/originalLanguage，读回补齐详情展示字段。
   * tmdbId 优先取条目 externalId（正数满足 workVersions 的 id>0 校验），custom 伪 ID 沿用条目值。
   */
  private metaFromItemRow(item: Record<string, any>, isCustom: boolean): TmdbMetaColumn {
    const extra = item.extraMeta && typeof item.extraMeta === 'object' ? item.extraMeta : null
    const numericExternalId = Number(item.externalId)
    // 正数外部 ID 直接用；custom 伪 ID 或异常值回退时间戳，保证作品聚合独立成组且 id>0
    const tmdbId = numericExternalId > 0 ? numericExternalId : Date.now()
    const mediaType = (PRIMARY_BINDABLE_KINDS.includes(String(item.kind))
      ? item.kind
      : 'movie') as TmdbMetaColumn['mediaType']
    return {
      tmdbId,
      source: isCustom ? 'custom' : (externalSourceToMetaSource(item.externalSource) ?? 'tmdb'),
      mediaType,
      title: item.title,
      originalTitle: item.originalTitle ?? null,
      releaseDate: item.releaseDate ?? null,
      year: item.year ?? null,
      posterPath: item.posterPath ?? null,
      backdropPath: null,
      overview: item.overview || '',
      voteAverage: item.voteAverage ?? null,
      genres: Array.isArray(item.genres) ? item.genres : [],
      credits: readCreditsFromExtra(extra) ?? null,
      runtime: readRuntimeFromExtra(extra),
      spokenLanguages: readLanguagesFromExtra(extra),
      originalLanguage: (extra?.[ORIGINAL_LANGUAGE_EXTRA_KEY] as string | null | undefined) ?? null,
      collectionName: (extra?.[COLLECTION_NAME_EXTRA_KEY] as string | null | undefined) ?? null,
      retrievedAt: new Date().toISOString()
    }
  }

  /**
   * 自定义匹配信息（2026-09-12）：管理员手工填写元数据直接绑定，不经外部平台。
   * tmdbId 用绑定时的时间戳伪 ID——正数保证 workVersions 的 id>0 校验合法，
   * 唯一性保证各资源在作品聚合中独立成组（不会因固定值被错误归并为同一部作品）。
   */
  async customBind(shareId: string, input: CustomMetaInput, options?: { purgeForeignWorks?: boolean }): Promise<TmdbMetaColumn> {
    const title = input.title.trim()
    if (!title) throw new BusinessError('请提供资源标题', 400)
    if (input.posterPath && !/^https?:\/\//i.test(input.posterPath.trim())) {
      throw new BusinessError('海报地址必须为 http(s) 完整 URL', 400)
    }

    // 伪 ID 稳定化（0924 自测补漏）：同资源重复绑定沿用旧 custom ID——
    // 此前每次 Date.now() 产生新 groupKey → 新旧两条 custom 条目并存、一资源两卡；
    // 沿用旧 ID 后 groupKey 稳定，重绑收敛到同一条目
    const share = await this.shareRepo.findById(shareId, { attributes: ['tmdbMeta'] })
    const oldMeta = ((share?.get?.({ plain: true }) ?? share) ?? {}) as any
    const stableTmdbId =
      oldMeta?.tmdbMeta?.source === 'custom' && Number(oldMeta.tmdbMeta.tmdbId) > 0
        ? Number(oldMeta.tmdbMeta.tmdbId)
        : Date.now()

    const meta: TmdbMetaColumn = {
      tmdbId: stableTmdbId,
      source: 'custom',
      // custom 条目支持九枚举 kind（.docs/09-22 §9.1 全类型手工条目）；JSON 列按实存储，
      // 类型上窄于 TmdbMetaColumn.mediaType 四枚举故显式收窄标注
      mediaType: input.mediaType as TmdbMetaColumn['mediaType'],
      title,
      originalTitle: input.originalTitle?.trim() || null,
      releaseDate: null, // 自定义只采集年份，具体日期留空（C 端展示 year 优先）
      year: input.year ?? null,
      posterPath: input.posterPath?.trim() || null,
      backdropPath: null,
      overview: input.overview?.trim() || '',
      voteAverage: input.voteAverage ?? null,
      genres: input.genres?.filter(Boolean) ?? [],
      retrievedAt: new Date().toISOString()
    }

    const affected = await this.shareRepo.update(shareId, {
      tmdbMeta: meta,
      manualMatch: true,
      title: meta.title, // 与 manualBind 同理：人工断言身份，标题一并纠正
      metaMatchStatus: metaMatchStatusOf(meta)
    })
    if (!affected) throw new BusinessError('分享不存在', 404)

    // 与 manualBind 同理：先摘旧主绑定边再挂新边（顺序不可反，见 manualBind 注释）
    // 0922 T5.3：自定义重绑同样失效标题缓存键（custom 无外部平台详情，伪 ID 键无缓存价值）
    void metaCacheService.invalidate('tmdb', metaCacheKeys.query(meta.title))
    detailOnlyLogger.info(
      `[MetaMatchService] 自定义匹配 ${shareId.slice(0, 8)} → ${meta.title}(${meta.year}) type=${meta.mediaType}`
    )
    // item 化（0924 自测补漏）：同 manualBind，自定义绑定必须写 share_item
    const primaryItemId = await shareItemService.syncShareItems(shareId, meta, [])
    // 重绑=替换语义：resolveItem 的合并只补 null 不改已有标题，这里以人工断言覆盖
    await shareItemService.overwriteCustomPrimary(shareId, meta)
    if (options?.purgeForeignWorks && primaryItemId) {
      await shareItemService.purgeForeignWorkEdges(shareId, [primaryItemId])
    }
    return meta
  }
}

export const metaMatchService = new MetaMatchService()
