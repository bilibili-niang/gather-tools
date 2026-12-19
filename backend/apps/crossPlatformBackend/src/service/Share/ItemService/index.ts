/**
 * ShareItem Service - item 化模型写入口（.docs/09-22/资源item化模型重构需求实现文档.md 步骤 4；
 * 0923-item-normalize 规范化改造：item 变全站唯一条目实体 + share_item_map 关联边表）
 *
 * 写路径语义：一行 item = 全站唯一逻辑条目（「黑镜 S4」全站一行，groupKey 唯一键归并）；
 * 「哪些资源包含它」= share_item_map 边（itemId+shareId 唯一，边挂 evidence/contentConfidence）。
 * 写入动作统一为「解析或创建条目（resolveItem）+ 挂边（upsertEdge）」，对调用方签名不变。
 *
 * 条目元数据合并（resolveItem 已存在时）：null 字段补上不覆盖清空；matchStatus 只升不降
 * （verified>matched>pending/notFound，降级尝试忽略，升到 verified 的同时落 verifiedAt）；
 * matchConfidence 冲突取更高一方。
 * 别名单向归并（防重复条目分叉）：同一逻辑条目先以 t: 键入库（当时 notFound）、后拿到真实外部 ID
 * 再写入会算出 e: 键——e: 键新建时收编同名 t: 旧条目（过继边 + 补元数据 + 硬删旧行，见
 * adoptTitleAliasItems）；只做 e: 收编 t: 单向，t: 写入不反向触碰已有 e: 条目。
 * 管理端条目管理（listAdminItems/updateAdminItem/mergeItem/deleteItem/removeEdge 等）：
 * ShareItemController 专用，无公开口径限制（可见隐藏条目/隐藏边），重键等纯决策在 ./admin-helpers。
 * 失败语义与 attachShareFilms 一致：fire-and-forget 调用方约定，自吞异常仅告警。
 */
import { Op, literal, type Transaction } from 'sequelize'
import ShareItem, { ITEM_EXTERNAL_SOURCE_VALUES, type ItemEvidence, type ItemExternalSource, type ItemKind, type ItemMatchStatus } from '@/schema/share/ShareItem'
import ShareItemMap from '@/schema/share/ShareItemMap'
import Share, {
  resolveMetaMatchStatus,
  pickBestEvidenceItem,
  type MetaMatchStatus,
  type TmdbMetaColumn
} from '@/schema/share/Share'
import { itemGroupKey, workKeyOfGroupKey } from '@/service/Share/shared/itemGroupKey'
import { ensureWork, findAliasWorkId, retargetWork } from '@/service/Share/shared/workIdentity'
import { invalidateWorksCache } from '@/service/Share/shared/worksCache'
import { shouldAdoptByPrimary, findPlaceholderPrimaryToDrop } from '@/service/Share/shared/primaryAdopt'
import { workEvidencePaths } from '@/service/Share/shared/workEvidence'
import { buildExtraMetaFromTmdbMeta } from '@/service/Share/shared/metaExtra'
import { info as logInfo, debug as logDebug, warn as logWarn } from '@/config/log4j'
import { BusinessError } from '@behind/utils'
import {
  mergeEdgeEvidence, resolveAdminRekey, REKEY_FIELDS, MAX_EVIDENCE_PATHS,
  type AdminRekeyPatch
} from './admin-helpers'

/** 与 FilmService.WorkItem 同构（enrichWorks 产出形态） */
interface WorkItem {
  title: string
  tmdbId?: number
  mediaType?: 'movie' | 'tv' | 'game' | 'book' | 'comic' | 'software' | 'course' | 'music' | 'other'
  seasonNumber?: number | null
  originalTitle?: string | null
  releaseDate?: string | null
  year?: number | null
  posterPath?: string | null
  overview?: string | null
  voteAverage?: number | null
  genres?: string[] | null
  source?: string
  evidence?: string | null
  /** P1：LLM 产出的多路证据路径；缺省时回退到 evidence 单条 */
  evidencePaths?: string[] | null
  sizeHint?: string | null
  contentTypeSource?: string | null
  contentConfidence?: number | null
  extraMeta?: Record<string, unknown> | null
}

/** resolveItem 的条目级入参（跨资源共享部分；evidence/contentConfidence 属资源维度走边表） */
interface ItemBase extends Record<string, unknown> {
  title: string
  kind: string
  seasonNumber: number
  externalSource: ItemExternalSource
  externalId: string
  matchStatus: ItemMatchStatus
  matchConfidence: number | null
  originalTitle: string | null
  year: number | null
  releaseDate: string | null
  posterPath: string | null
  overview: string | null
  voteAverage: number | null
  genres: string[] | null
  extraMeta: Record<string, unknown> | null
}

/** 读路径回传形状 = item 全字段 plain + 边上三字段（保持旧「行」形状兼容，消费方按 it.evidence?.paths 取值） */
export type ShareItemWithEdge = Record<string, any>

/** matchStatus 升级序（只升不降；pending 与 notFound 同层，互不算升降） */
const MATCH_STATUS_RANK: Record<ItemMatchStatus, number> = { verified: 3, matched: 2, pending: 1, notFound: 1 }

/**
 * 边行是否主绑定（资源 tmdbMeta 指向的条目；2026-10-03 手动匹配弹窗「当前匹配」判定用）。
 * 镜像边（evidence=null）恒为主绑定；重绑到已有识别证据边的条目时不产生镜像行
 * （upsertEdge findOrCreate 合并保留原证据），此时按条目键（来源+外部ID+类型+季号）判定
 */
export function isPrimaryItemRow(
  row: { externalSource: string; externalId: string | null; kind: string; seasonNumber: number; evidence: ItemEvidence | null },
  meta: TmdbMetaColumn | null
): boolean {
  if (row.evidence === null) return true
  if (!meta) return false
  const externalId = Number(meta.tmdbId) > 0 ? String(meta.tmdbId) : ''
  if (!externalId) return false
  return (
    row.externalSource === toExternalSource(meta.source) &&
    row.externalId === externalId &&
    row.kind === (meta.mediaType || 'movie') &&
    Number(row.seasonNumber) === 0
  )
}

/** 条目级元数据合并字段（null 补齐、有值不覆盖） */
const META_FILL_KEYS = [
  'originalTitle', 'year', 'releaseDate', 'posterPath', 'overview', 'voteAverage', 'genres', 'extraMeta'
] as const

/** 读路径 item 字段白名单（仓储纪律：attributes 显式投影，不 SELECT *） */
const ITEM_ATTRIBUTES = [
  'id', 'workId', 'groupKey', 'title', 'originalTitle', 'kind', 'seasonNumber',
  'externalSource', 'externalId', 'matchStatus', 'matchConfidence', 'verifiedAt',
  'year', 'releaseDate', 'posterPath', 'overview', 'voteAverage', 'genres', 'extraMeta',
  'status', 'createdAt', 'updatedAt'
] as const

/** enrich 的 source → item externalSource 枚举（rule 等站内来源落 none） */
function toExternalSource(source: string | null | undefined): ItemExternalSource {
  const s = String(source ?? '')
  // game → rawg（0926）：meta.provider 的 RAWG 游戏来源标记为 'game'，而 item externalSource
  // 枚举与 works 识别链路都用 'rawg'——不归一会导致手动绑定的主绑定边落到 t: 标题键分叉条目，
  // 与识别产物 e:rawg:* 条目分裂（同一资源两条目、重绑看似不生效）
  if (s === 'game') return 'rawg'
  if ((ITEM_EXTERNAL_SOURCE_VALUES as readonly string[]).includes(s) || s === 'custom') return s as ItemExternalSource
  return 'none'
}

/** 特殊空格归一（网盘文件名常见 NBSP/U+3000；与回填脚本同口径） */
function normTitle(s: string): string {
  return String(s ?? '').replace(/[\u00a0\u2002-\u200a\u202f\u3000]/g, ' ').trim().slice(0, 200)
}


/** 值是否值得落库（null/undefined/空串/空数组视为无值；externalSource 的 none 视为无正 ID） */
function isMeaningful(key: string, v: unknown): boolean {
  if (v === null || v === undefined || v === '') return false
  if (key === 'genres' && Array.isArray(v) && v.length === 0) return false
  if (key === 'externalSource' && v === 'none') return false
  return true
}

export default class ShareItemService {
  private readonly logTag = '[ShareItemService]'

  /**
   * 解析或创建全站唯一条目：groupKey = itemGroupKey(base)（e:外部ID / t:规整标题 两类口径），
   * findOrCreate({where:{groupKey}})；已存在时做元数据合并（见文件头注释）后 save，返回条目 id。
   * e: 键新建时单向收编同名 t: 旧条目（adoptTitleAliasItems，防同一内容 t:/e: 两条分叉）。
   */
  private async resolveItem(
    base: ItemBase,
    options?: { transaction?: Transaction; preferredWorkId?: string }
  ): Promise<string> {
    const groupKey = itemGroupKey(base)
    // 作品身份（workId）：新建条目时确定，且必须可继承——重匹配 t:→e: 时沿用旧条目的 workId，
    // 否则每次重匹配都会新建作品，身份照样漂移（2026-12-10 改造核心）。
    // 优先级：显式继承 > 同标题 t: 别名继承 > 按 workKey 查/建。
    let workId: string | undefined = options?.preferredWorkId
    if (!workId && groupKey.startsWith('e:')) {
      const aliasKey = itemGroupKey({ ...base, externalSource: 'none', externalId: '' })
      workId = (await findAliasWorkId(aliasKey, options)) ?? undefined
    }
    const workKey = workKeyOfGroupKey(groupKey)
    if (!workId) workId = await ensureWork(workKey ?? groupKey, base, options)

    const defaults: Record<string, unknown> = { ...(base as Record<string, unknown>), groupKey, workId }
    // 创建即 verified → 落校验时间（ItemBase 无此列，创建分支在 defaults 上按需补）
    if (base.matchStatus === 'verified') defaults.verifiedAt = new Date()
    const [row, created] = await ShareItem.findOrCreate({
      where: { groupKey },
      defaults: defaults as any,
      transaction: options?.transaction
    })
    if (created) {
      // 身份继承：若 workId 来自别名/显式继承，把作品的 canonicalKey 更新到新键（身份不变，键变化）。
      if (workKey && workId) await retargetWork(workId, workKey, base, options)
      await this.adoptTitleAliasItems(row, groupKey, base, options)
      return row.id
    }
    // 复用已有条目：不强行改 workId（多季条目共享作品身份，避免破坏聚合）。
    // 但若行缺 workId（回填前的历史脏数据兜底），补挂一次。
    if (!(row as any).workId && workId) {
      await row.update({ workId } as any, { transaction: options?.transaction })
    }

    const patch: Record<string, unknown> = {}
    // 元数据：null 字段补上（不覆盖已有值）
    for (const key of META_FILL_KEYS) {
      // extraMeta 是 JSON 扩展位（collectionName/credits/runtime… 各自独立键），
      // 整体判空会让「已有 collectionName」的行永远写不进 credits（2026-12-10 详情页需求），故走键级合并
      if (key === 'extraMeta') continue
      const incoming = base[key]
      if (isMeaningful(key, incoming) && !isMeaningful(key, row.get(key as any))) patch[key] = incoming
    }
    // extraMeta 键级浅合并：只补缺失键，不覆盖已有值（管理员/其他来源写入的键优先）
    const incomingExtra = base.extraMeta && typeof base.extraMeta === 'object' ? base.extraMeta : null
    if (incomingExtra) {
      const current = row.get('extraMeta') as Record<string, unknown> | null
      const merged: Record<string, unknown> = { ...(current ?? {}) }
      let changed = false
      for (const [k, v] of Object.entries(incomingExtra)) {
        if (!isMeaningful(`extraMeta.${k}`, merged[k]) && isMeaningful(`extraMeta.${k}`, v)) {
          merged[k] = v
          changed = true
        }
      }
      if (changed) patch.extraMeta = merged
    }
    // 外部 ID：t: 键归并的行可能缺正 ID（首次 rule 识别 none，后被 tmdb 命中）——补齐不覆盖
    if (isMeaningful('externalSource', base.externalSource) && !isMeaningful('externalSource', row.externalSource)) {
      patch.externalSource = base.externalSource
    }
    if (base.externalId && !row.externalId) patch.externalId = base.externalId
    // matchStatus 只升不降（降级尝试忽略）
    if (MATCH_STATUS_RANK[base.matchStatus] > MATCH_STATUS_RANK[row.matchStatus]) patch.matchStatus = base.matchStatus
    // 升到 verified 的那一刻落校验时间
    if (patch.matchStatus === 'verified') patch.verifiedAt = new Date()
    // matchConfidence 冲突取更高一方
    if (typeof base.matchConfidence === 'number' && (row.matchConfidence === null || base.matchConfidence > row.matchConfidence)) {
      patch.matchConfidence = base.matchConfidence
    }
    if (Object.keys(patch).length) await row.update(patch, { transaction: options?.transaction })
    return row.id
  }

  /**
   * t: 别名单向收编（只做 e: 收编 t:）：e: 键条目新建时，查同内容 t: 键的旧条目（先以 notFound
   * 入库、后拿到真实外部 ID 产生的分叉行）——①边全部过继到新条目（uk(itemId,shareId) 冲突即两边
   * 已有同 share 边时，旧边 evidence 并进新边再删旧边）；②旧行富元数据按 META_FILL_KEYS 补齐新行；
   * ③硬删旧行（ShareItem paranoid:false 本就无软删）。单向性：t: 写入不反向触碰已有 e: 条目，
   * 避免低置信 notFound 写入污染高置信条目。锦上添花语义：全程 try/catch，失败仅告警不阻断主写入。
   */
  private async adoptTitleAliasItems(
    row: ShareItem,
    groupKey: string,
    base: ItemBase,
    options?: { transaction?: Transaction }
  ): Promise<void> {
    try {
      // 仅 e: 键需要收编（t: 键的「另一口径」别名即自身）
      if (!groupKey.startsWith('e:')) return
      const aliasKey = itemGroupKey({ ...base, externalSource: 'none', externalId: '' })
      if (!aliasKey || aliasKey === groupKey) return
      const aliasRows = await ShareItem.findAll({
        where: { groupKey: aliasKey, status: 0 },
        transaction: options?.transaction
      })
      for (const oldRow of aliasRows) {
        // ① 过继边：无冲突 = 旧边原样改挂新条目；冲突 = 旧边 evidence/置信度并进已存在的新边后删旧边
        const oldEdges = await ShareItemMap.findAll({
          where: { itemId: oldRow.id },
          transaction: options?.transaction
        })
        for (const oldEdge of oldEdges) {
          const shareId = oldEdge.shareId
          const [newEdge, edgeCreated] = await ShareItemMap.findOrCreate({
            where: { itemId: row.id, shareId },
            defaults: {
              itemId: row.id,
              shareId,
              evidence: oldEdge.evidence ?? null,
              contentConfidence: oldEdge.contentConfidence ?? null,
              status: oldEdge.status
            },
            transaction: options?.transaction
          })
          if (edgeCreated) continue
          const edgePatch: Record<string, unknown> = {}
          const merged = mergeEdgeEvidence(newEdge.evidence ?? null, oldEdge.evidence ?? null)
          if (JSON.stringify(merged) !== JSON.stringify(newEdge.evidence ?? null)) edgePatch.evidence = merged
          if (newEdge.contentConfidence === null && oldEdge.contentConfidence !== null) {
            edgePatch.contentConfidence = oldEdge.contentConfidence
          }
          if (Object.keys(edgePatch).length) await newEdge.update(edgePatch, { transaction: options?.transaction })
          await oldEdge.destroy({ transaction: options?.transaction })
        }
        // ② 旧行富元数据补齐新行（null 补上不覆盖，如旧行有海报新行没有）
        const metaPatch: Record<string, unknown> = {}
        for (const key of META_FILL_KEYS) {
          const incoming = oldRow.get(key as any)
          if (isMeaningful(key, incoming) && !isMeaningful(key, row.get(key as any))) metaPatch[key] = incoming
        }
        if (Object.keys(metaPatch).length) await row.update(metaPatch, { transaction: options?.transaction })
        // ③ 硬删旧行
        await oldRow.destroy({ transaction: options?.transaction })
        logInfo(`${this.logTag} t: 别名收编完成 aliasKey=${aliasKey} oldId=${oldRow.id} newId=${row.id}`)
        // t: 组自此消失（成员并入 e: 组）——首页旧 t: 卡需失效（事务场景由调用方提交后统一失效）
        if (!options?.transaction) invalidateWorksCache()
      }
    } catch (e) {
      logWarn(`${this.logTag} t: 别名收编失败（不阻断主写入）groupKey=${groupKey}`, { error: (e as Error).message })
    }
  }

  /**
   * 挂边（资源↔条目）：uk(itemId, shareId) findOrCreate；已存在时 evidence.paths 并集合并
   * （同一资源对同一条目多次识别，路径互补；sizeHint 保留原键、都有取新），
   * contentConfidence 仅在原边为空时补齐（不覆盖已有识别结果）
   */
  private async upsertEdge(
    shareId: string,
    itemId: string,
    evidence: ItemEvidence | null,
    contentConfidence: number | null,
    options?: { transaction?: Transaction }
  ): Promise<void> {
    const [row, created] = await ShareItemMap.findOrCreate({
      where: { itemId, shareId },
      defaults: { itemId, shareId, evidence, contentConfidence, status: 0 },
      transaction: options?.transaction
    })
    if (created) return
    const patch: Record<string, unknown> = {}
    const merged = mergeEdgeEvidence(row.evidence ?? null, evidence)
    if (JSON.stringify(merged) !== JSON.stringify(row.evidence ?? null)) patch.evidence = merged
    if (row.contentConfidence === null && typeof contentConfidence === 'number') patch.contentConfidence = contentConfidence
    if (Object.keys(patch).length) await row.update(patch, { transaction: options?.transaction })
  }

  /**
   * 主绑定 → 条目 + 主绑定边（资源级主条目；tmdbMeta 的镜像，不改变 tmdbMeta 自身职责）。
   * custom 来源的伪 ID（时间戳）原样入 externalId——item 表外键本就是字符串，无 hack 语义。
   * 主绑定边 evidence=null（主条目来自资源级 tmdbMeta，无文件树证据）
   */
  async upsertPrimaryItem(
    shareId: string,
    meta: TmdbMetaColumn | null,
    options?: { transaction?: Transaction; preferredWorkId?: string }
  ): Promise<string | null> {
    if (!meta || !meta.title) return null
    const externalId = Number(meta.tmdbId) > 0 ? String(meta.tmdbId) : ''
    const source = toExternalSource(meta.source)
    const itemId = await this.resolveItem({
      title: normTitle(meta.title),
      kind: (meta.mediaType || 'movie') as string,
      seasonNumber: 0,
      externalSource: source,
      externalId,
      matchStatus: externalId ? 'matched' : 'pending',
      matchConfidence: externalId ? 0.9 : null,
      originalTitle: meta.originalTitle ?? null,
      year: meta.year ?? null,
      releaseDate: meta.releaseDate ?? null,
      posterPath: meta.posterPath ?? null,
      overview: meta.overview || null,
      voteAverage: meta.voteAverage ?? null,
      genres: Array.isArray(meta.genres) ? meta.genres : null,
      extraMeta: buildExtraMetaFromTmdbMeta(meta)
    }, options)
    // 重绑替换语义（0926）：主绑定边是 tmdbMeta 的镜像。重绑指向不同条目时必须摘掉指向
    // 旧条目的镜像边，否则资源同时挂在两个作品组——旧组卡片不消失，手动重绑「看起来没生效」
    // （0926 用户实测）。带 works 证据（evidence 非空）的边是内容事实，不受重绑影响；
    // 旧条目因此变孤儿（再无任何边）时连带硬删（与 cleanupPrimaryMirrorEdges 同语义）
    const staleMirrors = await ShareItemMap.findAll({
      where: { shareId, evidence: null, itemId: { [Op.ne]: itemId } },
      attributes: ['id', 'itemId'],
      raw: true,
      transaction: options?.transaction
    })
    if (staleMirrors.length) {
      await ShareItemMap.destroy({
        where: { id: { [Op.in]: staleMirrors.map((m: any) => String(m.id)) } },
        transaction: options?.transaction
      })
      const staleItemIds = [...new Set(staleMirrors.map((m: any) => String(m.itemId)))]
      for (const oldItemId of staleItemIds) {
        const rest = await ShareItemMap.count({ where: { itemId: oldItemId }, transaction: options?.transaction })
        if (rest === 0) await ShareItem.destroy({ where: { id: oldItemId }, transaction: options?.transaction })
      }
      logInfo(
        `${this.logTag} 重绑摘除旧主绑定边 shareId=${shareId.slice(0, 8)} 摘边=${staleMirrors.length} 旧条目=${staleItemIds.join(',')}`
      )
      // 摘边可能让旧条目所在组失去最后成员（首页死卡）——仅在真发生摘除时失效，
      // 富化首绑（staleMirrors 空，管线高频）不触发
      if (!options?.transaction) invalidateWorksCache()
    }
    await this.upsertEdge(shareId, itemId, null, null, options)
    return itemId
  }

  /**
   * 富化后的 works → 条目 + 出现边（批量；每条 work 一条边，evidence=该 work 的树路径）。
   * primary（2026-12-07）：资源主绑定条目，无自身外部 ID 且标题同作的 work 直接挂到该 e: 条目，
   * 不再新建 t: 卡——根治「诡秘之主」与「诡秘之主 第1季」同资源双卡分裂。
   */
  async upsertItemsFromWorks(
    shareId: string,
    works: WorkItem[],
    primary?: { itemId: string | null; title: string | null; kind: string }
  ): Promise<string[]> {
    const writtenItemIds: string[] = []
    for (const w of works ?? []) {
      if (!w?.title) continue
      const kind = String(w.mediaType ?? 'other')
      const seasonNumber = Number(w.seasonNumber) > 0 ? Number(w.seasonNumber) : 0
      const volumeId = (w.extraMeta as any)?.volumeId
      const externalId = Number(w.tmdbId) > 0 ? String(Number(w.tmdbId)) : (volumeId ? String(volumeId) : '')
      const source = toExternalSource(w.source)
      const notFound = (w as any).notFound === true
      const matchStatus: ItemMatchStatus = externalId ? 'matched' : notFound ? 'notFound' : 'pending'
      const paths = workEvidencePaths(w)
      // 同作品归一：主绑定 e: 条目存在 + work 无自身正 ID + 标题强归一互含 + kind 一致 → 直接挂 e: 边
      if (
        primary?.itemId && primary.title &&
        shouldAdoptByPrimary(w, { itemId: primary.itemId, title: primary.title, kind: primary.kind }, externalId)
      ) {
        const adoptedEvidence: ItemEvidence | null = paths.length
          ? { paths, ...(w.sizeHint ? { sizeHint: w.sizeHint } : {}) }
          : null
        await this.upsertEdge(
          shareId,
          primary.itemId,
          adoptedEvidence,
          typeof w.contentConfidence === 'number' ? w.contentConfidence : null
        )
        logDebug(`${this.logTag} works 归一到主绑定 shareId=${shareId.slice(0, 8)} work="${w.title}" → item=${primary.itemId.slice(0, 8)}`)
        writtenItemIds.push(primary.itemId)
        continue
      }
      const itemId = await this.resolveItem({
        title: normTitle(w.title),
        kind,
        seasonNumber,
        externalSource: externalId ? source : 'none',
        externalId,
        matchStatus,
        matchConfidence: externalId ? 0.8 : null,
        originalTitle: w.originalTitle ?? null,
        year: w.year ?? null,
        releaseDate: w.releaseDate ?? null,
        posterPath: w.posterPath ?? null,
        overview: w.overview || null,
        voteAverage: w.voteAverage ?? null,
        genres: Array.isArray(w.genres) ? w.genres : null,
        extraMeta: w.extraMeta ?? (w.sizeHint ? { sizeHint: w.sizeHint } : null)
      })
      const evidence: ItemEvidence | null = paths.length
        ? { paths, ...(w.sizeHint ? { sizeHint: w.sizeHint } : {}) }
        : null
      await this.upsertEdge(
        shareId,
        itemId,
        evidence,
        typeof w.contentConfidence === 'number' ? w.contentConfidence : null
      )
      writtenItemIds.push(itemId)
    }
    return writtenItemIds
  }

  /**
   * 手动匹配附加作品 → 条目 + 手动边（2026-10-03 手动匹配多选：管理员对合集资源的
   * 多作品人工断言）。手动边 evidence={paths:[],manual:true}——无文件树证据路径，
   * 但必须与 evidence=null 的主绑定镜像边区分开：镜像边会被下次主绑定重绑摘除，
   * 手动断言边不能被误伤（mergeEdgeEvidence 保留 manual 标记）
   */
  async upsertManualWorkItems(
    shareId: string,
    metas: TmdbMetaColumn[],
    options?: { transaction?: Transaction }
  ): Promise<string[]> {
    const itemIds: string[] = []
    for (const meta of metas ?? []) {
      if (!meta?.title) continue
      const externalId = Number(meta.tmdbId) > 0 ? String(meta.tmdbId) : ''
      const itemId = await this.resolveItem({
        title: normTitle(meta.title),
        kind: (meta.mediaType || 'movie') as string,
        seasonNumber: 0,
        externalSource: toExternalSource(meta.source),
        externalId,
        matchStatus: externalId ? 'matched' : 'pending',
        matchConfidence: externalId ? 0.9 : null,
        originalTitle: meta.originalTitle ?? null,
        year: meta.year ?? null,
        releaseDate: meta.releaseDate ?? null,
        posterPath: meta.posterPath ?? null,
        overview: meta.overview || null,
        voteAverage: meta.voteAverage ?? null,
        genres: Array.isArray(meta.genres) ? meta.genres : null,
      extraMeta: null
    }, options)
    await this.upsertEdge(shareId, itemId, { paths: [], manual: true }, null, options)
    itemIds.push(itemId)
    }
    if (itemIds.length) {
      logInfo(`${this.logTag} upsertManualWorkItems shareId=${shareId.slice(0, 8)} items=${itemIds.length}`)
    }
    return itemIds
  }

  /**
   * 管道统一入口：主绑定 + works 一次同步（爬取 hook / 批量审查双引擎 / runner / 手动重绑共用）。
   * 返回主绑定条目 id（meta 为空/无标题时 null），供手动绑定 purge 场景定位保留边；
   * fire-and-forget：失败仅告警不抛出（与 attachShareFilms 调用约定一致）
   */
  async syncShareItems(shareId: string, meta: TmdbMetaColumn | null, works: WorkItem[]): Promise<string | null> {
    try {
      const primaryItemId = await this.upsertPrimaryItem(shareId, meta)
      // 2026-12-07：把主绑定身份传给 works 写入，同作品 work 归一到 e: 条目，杜绝同资源 t:/e: 双卡
      const writtenItemIds = await this.upsertItemsFromWorks(shareId, works, primaryItemId ? {
        itemId: primaryItemId,
        title: meta?.title ?? null,
        kind: String(meta?.mediaType ?? 'movie')
      } : undefined)

      // 2026-12-09 首页短剧双卡根治：占位 meta（富化失败）建的 t:脏标题 主绑定卡，
      // 与 works 建的 t:干净剧名 证据卡同作双卡。实测 3488/3488 双卡 share 都有 works 边，
      // 故"占位 + 同作 works 唯一命中"时删脏主绑定镜像边（evidence=null），孤儿硬删。
      // 真 TMDB 命中 / 无 works / 合集多候选一律不动（纯函数保守判定）。
      const dropItemId = findPlaceholderPrimaryToDrop(meta, works, primaryItemId)
      // 防御：works 必须写出「不同于脏主绑定」的条目才删——若 works 归一到了 primary 自己
      // （如 works.kind 也=movie），删镜像边会让该资源失去唯一卡。
      const hasCleanWorkCard = dropItemId && writtenItemIds.some((id) => String(id) !== String(dropItemId))
      if (dropItemId && hasCleanWorkCard) {
        await this.dropPrimaryMirror(shareId, dropItemId)
        invalidateWorksCache()
      }

      // 逐 share 行降 debug：persistResource 管线每条资源都触发，info 曾日产 2 千行（2026-10-12）
      logDebug(`${this.logTag} syncShareItems shareId=${shareId.slice(0, 8)} works=${works?.length ?? 0} dropped=${dropItemId ? 1 : 0}`)
      return dropItemId ? null : primaryItemId
    } catch (e) {
      logWarn(`${this.logTag} syncShareItems 失败 shareId=${shareId}`, { error: (e as Error).message })
      return null
    }
  }

  /**
   * 删某资源指向指定条目的主绑定镜像边（evidence=null），条目再无其他边则硬删孤儿。
   * 2026-12-09 首页短剧双卡根治：与 upsertPrimaryItem 的 staleMirrors 清理同语义，抽成方法复用。
   * 只删 evidence=null 的镜像边——带证据的 works 边 / manual 断言边保留。
   */
  private async dropPrimaryMirror(shareId: string, itemId: string): Promise<void> {
    const mirrors = await ShareItemMap.findAll({
      where: { shareId, itemId, evidence: null },
      attributes: ['id'],
      raw: true
    })
    if (!mirrors.length) return
    await ShareItemMap.destroy({ where: { id: { [Op.in]: mirrors.map((m: any) => String(m.id)) } } })
    const rest = await ShareItemMap.count({ where: { itemId } })
    if (rest === 0) await ShareItem.destroy({ where: { id: itemId } })
    logInfo(`${this.logTag} 双卡归一摘脏主绑定 shareId=${shareId.slice(0, 8)} item=${itemId.slice(0, 8)} 镜像边=${mirrors.length}`)
  }

  /**
   * 自动匹配收录（2026-10-04 itemAutoMatch cron 用）：把标题键（t:）条目升级/收编到
   * 外部平台条目（e: 键）——resolveItem 复用或新建目标行（canonical 标题 + 全量元数据，
   * 已存在时 META_FILL 空位补齐 + matchStatus 只升不降；e: 新建自动收编同名 t: 旧条目），
   * 再把 t: 行残余边过继（upsertEdge 唯一键冲突自动合并 evidence）后硬删 t: 行。
   * 目标与入参同键（幂等重放）→ noop。matchConfidence 写 0.8，后续正常刮削可升级
   */
  async adoptExternalMatch(
    tItemId: string,
    match: {
      externalSource: string
      externalId: string | number
      title: string
      originalTitle?: string | null
      year?: number | null
      posterPath?: string | null
      overview?: string | null
      voteAverage?: number | null
      genres?: string[] | null
      kind?: string
    }
  ): Promise<'upgraded' | 'noop'> {
    const row = await ShareItem.findByPk(tItemId)
    if (!row) return 'noop'
    const seasonNumber = Number(row.seasonNumber) > 0 ? Number(row.seasonNumber) : 0
    const targetId = await this.resolveItem({
      title: normTitle(match.title),
      kind: String(match.kind || row.kind),
      seasonNumber,
      externalSource: toExternalSource(match.externalSource),
      externalId: String(match.externalId),
      matchStatus: 'matched',
      matchConfidence: 0.8,
      originalTitle: match.originalTitle ?? null,
      year: match.year ?? null,
      releaseDate: null,
      posterPath: match.posterPath ?? null,
      overview: match.overview || null,
      voteAverage: match.voteAverage ?? null,
      genres: Array.isArray(match.genres) ? match.genres : null,
      extraMeta: null
    })
    if (String(targetId) === String(tItemId)) return 'noop'

    // t: 行残余边过继（若 resolveItem 的同名收编已处理则此处为空集，幂等）
    const myEdges = (await ShareItemMap.findAll({ where: { itemId: tItemId } })) as any[]
    for (const e of myEdges) {
      await this.upsertEdge(String(e.shareId), String(targetId), e.evidence ?? null, e.contentConfidence ?? null)
      await e.destroy()
    }
    const still = await ShareItem.findByPk(tItemId)
    if (still) await still.destroy()
    logInfo(
      `${this.logTag} 自动匹配收录 t:条目=${String(tItemId).slice(0, 8)} → e:条目=${String(targetId).slice(0, 8)} (${match.externalSource}:${match.externalId})「${match.title}」`
    )
    // t: 组自此消失（成员过继到 e: 组）——首页旧 t: 卡需失效
    invalidateWorksCache()

    // 状态同步（2026-12-09 语义修复）：条目层命中外部平台 = 该资源已识别。
    // 此前本条路径只写条目、不回看 share.tmdbMeta，导致「已匹配图书」的资源刮削状态永久停在查无。
    // 受影响资源 = 原 t: 边的全部 share + e: 条目的全部 share，逐条按「主绑定 + 条目证据」重算。
    const targetEdges = (await ShareItemMap.findAll({ where: { itemId: targetId }, attributes: ['shareId'], raw: true })) as any[]
    const shareIds = [...new Set([
      ...myEdges.map((e: any) => String(e.shareId)),
      ...targetEdges.map((e: any) => String(e.shareId))
    ])].filter(Boolean)
    for (const shareId of shareIds) {
      try {
        await this.recomputeShareMetaStatus(shareId)
      } catch (e) {
        // 状态回写失败不影响收录结果（条目/边已落库），只记告警留给回填脚本兜
        logWarn(`${this.logTag} 自动收录后状态重算失败 share=${shareId.slice(0, 8)}`, { error: (e as Error).message })
      }
    }

    return 'upgraded'
  }

  /** 资源下已识别的外部条目（e: 条目且 matchStatus=matched/verified），用于状态重算与主绑定回写 */
  /**
   * 取文件树里的文件名（回写闸门的第二信号）：最多 400 个（要算「命中占整包比例」）；
   * 只看文件名本身，不做路径拼接——对齐用的是标题包含/公共子串，路径噪声反而会稀释匹配。
   */
  private collectTreeFileNames(tree: any, limit = 400): string[] {
    const names: string[] = []
    const walk = (node: any) => {
      if (!node || names.length >= limit) return
      if (node.type === 'file') {
        if (typeof node.name === 'string' && node.name) names.push(node.name)
        return
      }
      for (const child of node.children ?? []) {
        if (names.length >= limit) return
        walk(child)
      }
    }
    walk(tree)
    return names
  }

  private async listExternalMatchedItems(shareId: string, transaction?: Transaction): Promise<Record<string, any>[]> {
    const edges = (await ShareItemMap.findAll({
      where: { shareId },
      attributes: ['itemId'],
      transaction,
      raw: true
    })) as any[]
    const itemIds = edges.map((e: any) => String(e.itemId)).filter(Boolean)
    if (itemIds.length === 0) return []
    return (await ShareItem.findAll({
      where: { id: itemIds, matchStatus: { [Op.in]: ['matched', 'verified'] } },
      // verified 在前（人工/校验过的身份更可信），同级按置信度降序——避免插入序决定主绑定
      order: [[literal("FIELD(matchStatus, 'verified', 'matched')"), 'ASC'], ['matchConfidence', 'DESC']],
      transaction,
      raw: true
    })) as any[]
  }

  /**
   * 条目 → 主绑定元数据（仅在主绑定为空/notFound 占位、且人工未断言时用于回写）。
   * 只接受 TmdbMetaColumn 的四枚举 mediaType；comic/software/course/music 等条目形态
   * 没有对应的主绑定类型，返回 null（调用方只写状态、不动 tmdbMeta）。
   * externalId 非数字时用时间戳伪 ID（与 customBind 的稳定化口径一致，保证作品聚合独立成组）。
   */
  private metaFromExternalItem(item: Record<string, any> | null | undefined): TmdbMetaColumn | null {
    if (!item) return null
    const kind = String(item.kind ?? '')
    if (!['movie', 'tv', 'game', 'book'].includes(kind)) return null
    // item 侧 game 拼写为 rawg，主绑定侧为 game（toExternalSource 的反向映射）
    const rawSource = String(item.externalSource ?? '').trim()
    const source = rawSource === 'rawg' ? 'game' : rawSource
    const numericId = Number(item.externalId)
    const tmdbId = Number.isFinite(numericId) && numericId > 0 ? numericId : Date.now()
    return {
      tmdbId,
      source: source as TmdbMetaColumn['source'],
      mediaType: kind as TmdbMetaColumn['mediaType'],
      title: String(item.title ?? ''),
      originalTitle: item.originalTitle ?? null,
      releaseDate: item.releaseDate ?? null,
      year: item.year ?? null,
      posterPath: item.posterPath ?? null,
      backdropPath: null,
      overview: item.overview ?? '',
      voteAverage: item.voteAverage ?? null,
      genres: Array.isArray(item.genres) ? item.genres : [],
      retrievedAt: new Date().toISOString()
    }
  }

  /**
   * 重算单个资源的刮削状态（唯一入口，2026-12-09）：
   * 依据 = 主绑定 tmdbMeta + 该资源全部条目证据，取最高等级结论（resolveMetaMatchStatus）。
   * 当结论为 matched 但主绑定仍是空/notFound 占位、且 manualMatch=false 时，
   * 用条目元数据回写 tmdbMeta——保证列表状态、详情展示、健康度 notFoundStale 口径一致。
   * 人工断言（manualMatch=true）永不自动覆盖。
   */
  async recomputeShareMetaStatus(
    shareId: string,
    options?: { metaOverride?: TmdbMetaColumn | null; transaction?: Transaction; writeBackMeta?: boolean }
  ): Promise<MetaMatchStatus> {
    const share = await Share.findOne({
      where: { id: shareId },
      attributes: ['id', 'title', 'tmdbMeta', 'manualMatch', 'fileTree'],
      transaction: options?.transaction
    })
    if (!share) return 'unmatched'

    const items = await this.listExternalMatchedItems(shareId, options?.transaction)
    const meta = ('metaOverride' in (options ?? {}) ? options?.metaOverride : share.get('tmdbMeta')) as TmdbMetaColumn | null
    const status = resolveMetaMatchStatus(meta, items)

    const toUpdate: Record<string, unknown> = { metaMatchStatus: status }
    // writeBackMeta=false 用于「只改条目字段」的重匹配：状态按证据修正，但主绑定按操作者勾选保持不动
    if (options?.writeBackMeta !== false && status === 'matched' && !Boolean(share.get('manualMatch')) && (!meta || meta.notFound)) {
      // 回写比状态判定保守：择优 + 三路证据（资源标题 / 文件树文件名 / 唯一证据高置信），
      // 都对不上就只改状态不动主绑定。资源标题常是脏的（日期、序号），文件名往往还留着真名
      const adopted = this.metaFromExternalItem(
        pickBestEvidenceItem(items, {
          shareTitle: share.get('title') as string,
          fileNames: this.collectTreeFileNames((share.get('fileTree') as any)?.tree),
          allowSoleEvidence: true
        })
      )
      if (adopted) toUpdate.tmdbMeta = adopted
    }
    await Share.update(toUpdate, { where: { id: shareId }, transaction: options?.transaction })
    return status
  }

  /** 批量重算（自动收录、回填脚本用）：逐条自吞异常，返回成功条数 */
  async recomputeShareMetaStatuses(shareIds: string[]): Promise<number> {
    let done = 0
    for (const shareId of [...new Set(shareIds.filter(Boolean))]) {
      try {
        await this.recomputeShareMetaStatus(shareId)
        done += 1
      } catch (e) {
        logWarn(`${this.logTag} 状态重算失败 share=${String(shareId).slice(0, 8)}`, { error: (e as Error).message })
      }
    }
    return done
  }

  /**
   * 查资源下挂载的条目行（2026-10-04 设主绑定用）：条目不存在或未挂载在该资源下返回 null。
   * 设主绑定语义只对「已挂边」的条目成立——断言主身份从既有归属中挑选
   */
  async getItemWithEdge(shareId: string, itemId: string): Promise<ShareItemWithEdge | null> {
    const edge = await ShareItemMap.findOne({
      where: { itemId, shareId },
      attributes: ['itemId'],
      raw: true
    })
    if (!edge) return null
    const item = await ShareItem.findOne({
      where: { id: itemId },
      attributes: [...ITEM_ATTRIBUTES],
      raw: true
    })
    return item ? (item as unknown as ShareItemWithEdge) : null
  }

  /**
   * 清空资源指向「保留条目以外」的全部归属边（0926 手动匹配 purge 选项）：
   * 管理员断言资源身份为选定作品集合时，连带摘掉集合外的全部边（含历史识别证据边），
   * 孤儿条目连带清理（与 cleanupPrimaryMirrorEdges/removeEdge 同语义）。
   * 2026-10-03 多选：keepItemIds = 主匹配 + 全部附加选中项
   */
  async purgeForeignWorkEdges(
    shareId: string,
    keepItemIds: string[],
    options?: { transaction?: Transaction }
  ): Promise<{ removedEdges: number; removedItems: number }> {
    const keepIds = [...new Set(keepItemIds.filter(Boolean))]
    if (!keepIds.length) return { removedEdges: 0, removedItems: 0 }
    const foreign = await ShareItemMap.findAll({
      where: { shareId, itemId: { [Op.notIn]: keepIds } },
      attributes: ['id', 'itemId'],
      raw: true,
      transaction: options?.transaction
    })
    if (!foreign.length) return { removedEdges: 0, removedItems: 0 }
    await ShareItemMap.destroy({
      where: { id: { [Op.in]: foreign.map((f: any) => String(f.id)) } },
      transaction: options?.transaction
    })
    const foreignItemIds = [...new Set(foreign.map((f: any) => String(f.itemId)))]
    let removedItems = 0
    for (const itemId of foreignItemIds) {
      const rest = await ShareItemMap.count({ where: { itemId }, transaction: options?.transaction })
      if (rest === 0) {
        await ShareItem.destroy({ where: { id: itemId }, transaction: options?.transaction })
        removedItems++
      }
    }
    logInfo(
      `${this.logTag} 手动绑定 purge 外来作品边 shareId=${shareId.slice(0, 8)} 摘边=${foreign.length} 保留=${keepIds.length} 孤儿条目=${removedItems}`
    )
    if (!options?.transaction) invalidateWorksCache()
    return { removedEdges: foreign.length, removedItems }
  }

  /**
   * 资源的全部正常条目（详情页内容清单用）：边（status=0）→ 批查条目 → 拼装旧「行」形状
   * （item plain + shareId/evidence/contentConfidence，消费方按 it.evidence?.paths 取证据）
   */
  async listShareItems(shareId: string): Promise<ShareItemWithEdge[]> {
    const edges = await ShareItemMap.findAll({
      where: { shareId, status: 0 },
      attributes: ['itemId', 'evidence', 'contentConfidence'],
      raw: true
    })
    if (!edges.length) return []
    const itemIds = [...new Set(edges.map((e: any) => String(e.itemId)))]
    const items = await ShareItem.findAll({
      where: { id: { [Op.in]: itemIds }, status: 0 },
      attributes: [...ITEM_ATTRIBUTES],
      order: [['kind', 'ASC'], ['seasonNumber', 'ASC'], ['title', 'ASC']]
    })
    const edgeByItem = new Map(edges.map((e: any) => [String(e.itemId), e]))
    return items.map((it) => {
      const plain = it.get({ plain: true }) as Record<string, any>
      const edge = edgeByItem.get(String(plain.id))
      return {
        ...plain,
        shareId,
        evidence: edge?.evidence ?? null,
        contentConfidence: edge?.contentConfidence ?? null
      }
    })
  }

  /** 按 id 批量取条目（供读侧聚合）；仅正常状态；返回 = item plain + shareId + 边 evidence/contentConfidence */
  async listItemsByShareIds(shareIds: string[]): Promise<ShareItemWithEdge[]> {    if (!shareIds.length) return []
    const edges = await ShareItemMap.findAll({
      where: { shareId: { [Op.in]: shareIds }, status: 0 },
      attributes: ['itemId', 'shareId', 'evidence', 'contentConfidence'],
      raw: true
    })
    if (!edges.length) return []
    const itemIds = [...new Set(edges.map((e: any) => String(e.itemId)))]
    const items = await ShareItem.findAll({
      where: { id: { [Op.in]: itemIds }, status: 0 },
      attributes: [...ITEM_ATTRIBUTES],
      order: [['title', 'ASC']]
    })
    const itemById = new Map(items.map((it) => [String(it.get('id')), it.get({ plain: true }) as Record<string, any>]))
    // 同一条目可被多个资源包含（多条边）：一条边一行，保持旧「行=资源×条目」的下游消费形状
    const rows = edges
      .map((e: any) => {
        const item = itemById.get(String(e.itemId))
        if (!item) return null
        return { ...item, shareId: String(e.shareId), evidence: e.evidence ?? null, contentConfidence: e.contentConfidence ?? null }
      })
      .filter(Boolean) as ShareItemWithEdge[]
    return rows.sort((a, b) => (String(a.title) < String(b.title) ? -1 : 1))
  }

  /**
   * 找一个条目组（同 externalId+season）在指定资源范围内的成员 shareId 集合。
   * externalId 为裸外部 ID（不带领域前缀）；先按 externalId+season 定位条目，再经边表∩shareIds 去重
   */
  async findGroupShareIds(externalId: string, seasonNumber: number, shareIds: string[]): Promise<string[]> {
    if (!externalId || !shareIds.length) return []
    const items = await ShareItem.findAll({
      where: { externalId, seasonNumber, status: 0 },
      attributes: ['id'],
      raw: true
    })
    if (!items.length) return []
    const edges = await ShareItemMap.findAll({
      where: {
        itemId: { [Op.in]: items.map((r: any) => String(r.id)) },
        shareId: { [Op.in]: shareIds },
        status: 0
      },
      attributes: ['shareId'],
      raw: true
    })
    return [...new Set(edges.map((r: any) => String(r.shareId)))]
  }

  /**
   * 工作流 shareQuery 节点：条目白名单查询（2026-10-19 LLM 编排平台）
   * 条件固定三种（overview 为空 / 近 N 天高分 / 按 id），不接受任意 where——
   * 防止工作流节点放大成任意查询面（需求 §11 S2 业务节点纪律）
   */
  async listForWorkflow(criteria: {
    mode: 'overviewEmpty' | 'recentTopRated' | 'itemIds'
    limit: number
    ids?: string[]
    days?: number
  }): Promise<Array<Record<string, any>>> {
    const limit = Math.min(Math.max(1, Number(criteria.limit) || 20), 100)
    let where: Record<string, unknown>
    let order: Array<[string, string]>
    if (criteria.mode === 'itemIds') {
      if (!criteria.ids?.length) return []
      where = { id: { [Op.in]: criteria.ids }, status: 0 }
      order = [['title', 'ASC']]
    } else if (criteria.mode === 'overviewEmpty') {
      where = { status: 0, overview: null }
      order = [['updatedAt', 'DESC']]
    } else {
      const days = Math.min(Math.max(1, Number(criteria.days) || 7), 365)
      const since = new Date(Date.now() - days * 86400_000)
      where = { status: 0, overview: { [Op.ne]: null }, voteAverage: { [Op.ne]: null }, updatedAt: { [Op.gte]: since } }
      order = [['voteAverage', 'DESC']]
    }
    const rows = await ShareItem.findAll({
      where,
      attributes: [...ITEM_ATTRIBUTES],
      limit,
      order
    })
    return rows.map(r => r.get({ plain: true }) as Record<string, any>)
  }

  /**
   * 工作流 shareUpdate 节点：白名单字段更新（仅 overview），按 itemId 定位（2026-10-19）
   * 具名方法而非通用 update——防止工作流改到 status/fid 等危险字段
   */
  async updateOverview(itemId: string, overview: string): Promise<{ itemId: string }> {
    if (!itemId) throw new BusinessError('itemId 不能为空')
    if (!overview?.trim()) throw new BusinessError('overview 不能为空')
    const row = await ShareItem.findByPk(itemId)
    if (!row) throw new BusinessError(`条目不存在：${itemId}`)
    await row.update({ overview: overview.trim() })
    return { itemId }
  }

  /**
   * custom 重绑=替换语义：custom 伪 ID 稳定后同键条目必然已存在（syncShareItems 先行），
   * 此处以管理员人工断言覆盖条目元数据——resolveItem 的合并只补 null 不改已有标题，
   * 无法表达「重绑纠正」。仅对 source=custom 生效。
   */
  async overwriteCustomPrimary(shareId: string, meta: TmdbMetaColumn): Promise<void> {
    if (!meta.title || meta.source !== 'custom') return
    const groupKey = itemGroupKey({
      title: normTitle(meta.title),
      kind: String(meta.mediaType || 'other'),
      seasonNumber: 0,
      externalSource: 'custom',
      externalId: String(meta.tmdbId)
    })
    const row = await ShareItem.findOne({ where: { groupKey } })
    if (!row) return
    await row.update({
      title: normTitle(meta.title),
      kind: String(meta.mediaType || 'other') as ItemKind,
      originalTitle: meta.originalTitle ?? null,
      year: meta.year ?? null,
      releaseDate: meta.releaseDate ?? null,
      posterPath: meta.posterPath ?? null,
      overview: meta.overview || null,
      voteAverage: meta.voteAverage ?? null,
      genres: Array.isArray(meta.genres) ? meta.genres : null,
      matchStatus: 'matched',
      matchConfidence: 1,
      verifiedAt: new Date()
    })
    logInfo(`${this.logTag} overwriteCustomPrimary shareId=${shareId.slice(0, 8)} groupKey=${groupKey}`)
  }

  /** 按主键查单个正常条目（plain），无则 null */
  async findItemById(id: string): Promise<Record<string, any> | null> {
    if (!id) return null
    const row = await ShareItem.findOne({ where: { id, status: 0 }, attributes: [...ITEM_ATTRIBUTES] })
    return row ? (row.get({ plain: true }) as Record<string, any>) : null
  }

  /** 按 id 或 groupKey（e:/t: 前缀键）查单个正常条目（plain），无则 null */
  async findItemByKey(idOrKey: string): Promise<Record<string, any> | null> {
    const key = String(idOrKey ?? '').trim()
    if (!key) return null
    const where = /^[0-9a-f]{32}$/i.test(key) ? { id: key, status: 0 } : { groupKey: key, status: 0 }
    const row = await ShareItem.findOne({ where, attributes: [...ITEM_ATTRIBUTES] })
    return row ? (row.get({ plain: true }) as Record<string, any>) : null
  }

  /** 按条目 ids 批量取关联边（plain：itemId/shareId/evidence/contentConfidence/status），含隐藏边不过滤 */
  async listEdgesByItemIds(itemIds: string[]): Promise<Record<string, any>[]> {
    if (!itemIds.length) return []
    return ShareItemMap.findAll({
      where: { itemId: { [Op.in]: itemIds } },
      attributes: ['itemId', 'shareId', 'evidence', 'contentConfidence', 'status'],
      raw: true
    }) as Promise<Record<string, any>[]>
  }

  // ==================== 管理端条目管理（ShareItemController 专用，均无公开口径限制） ====================

  /**
   * 条目管理列表（管理端全表，含隐藏条目）：keyword LIKE title/originalTitle、kind/matchStatus/
   * status/externalSource 过滤，updatedAt DESC, id ASC 稳定排序。versionCount = 按 itemId 的边计数
   * （含隐藏边，管理视角）——两段式批查后 JS 拼装（页长 ≤100，代价可忽略；仓储纪律禁原生 SQL，
   * 不用 literal 子查询）。
   */
  async listAdminItems(params: {
    keyword?: string
    kind?: ItemKind
    matchStatus?: ItemMatchStatus
    status?: number
    externalSource?: ItemExternalSource
    current: number
    size: number
  }): Promise<{ records: Record<string, any>[]; total: number; current: number; size: number }> {
    const where: Record<string | symbol, unknown> = {}
    const kw = String(params.keyword ?? '').trim()
    if (kw) {
      // R6 同款口径：中文标题 + 外文原名双字段 LIKE（ORM 参数化，无注入面）
      where[Op.or] = [
        { title: { [Op.like]: `%${kw}%` } },
        { originalTitle: { [Op.like]: `%${kw}%` } }
      ]
    }
    if (params.kind) where.kind = params.kind
    if (params.matchStatus) where.matchStatus = params.matchStatus
    if (params.status !== undefined) where.status = params.status
    if (params.externalSource) where.externalSource = params.externalSource

    const { rows, count } = await ShareItem.findAndCountAll({
      where,
      attributes: [...ITEM_ATTRIBUTES],
      order: [['updatedAt', 'DESC'], ['id', 'ASC']],
      offset: (params.current - 1) * params.size,
      limit: params.size
    })
    const records = rows.map((r) => r.get({ plain: true }) as Record<string, any>)
    // versionCount/edgeCount（同值复用）：含隐藏边的全量边计数
    const ids = records.map((r) => String(r.id))
    const edges = await this.listEdgesByItemIds(ids)
    const countByItem = new Map<string, number>()
    for (const e of edges) {
      const k = String(e.itemId)
      countByItem.set(k, (countByItem.get(k) ?? 0) + 1)
    }
    for (const r of records) {
      const c = countByItem.get(String(r.id)) ?? 0
      r.versionCount = c
      r.edgeCount = c
    }
    return { records, total: count, current: params.current, size: params.size }
  }

  /**
   * 条目详情（管理端，含隐藏条目/隐藏边）：条目全字段 + edges 逐条 join share 概要
   * （shareTitle/platform/linkStatus/shareStatus + 边上 evidence/edgeStatus）。
   * 无公开 status=0 过滤——管理端要能看到垃圾条目并处理它。
   */
  async getAdminItemDetail(id: string): Promise<Record<string, any> | null> {
    if (!id) return null
    const row = await ShareItem.findOne({ where: { id }, attributes: [...ITEM_ATTRIBUTES] })
    if (!row) return null
    const plain = row.get({ plain: true }) as Record<string, any>
    const edges = await ShareItemMap.findAll({
      where: { itemId: id },
      attributes: ['shareId', 'evidence', 'contentConfidence', 'status'],
      raw: true
    })
    const shareIds = [...new Set(edges.map((e: any) => String(e.shareId)))]
    const shares = shareIds.length
      ? await Share.findAll({
          where: { id: { [Op.in]: shareIds } },
          attributes: ['id', 'title', 'platform', 'linkStatus', 'status'],
          raw: true
        })
      : []
    const shareById = new Map(shares.map((s: any) => [String(s.id), s]))
    plain.edges = edges.map((e: any) => {
      const s = shareById.get(String(e.shareId))
      return {
        shareId: String(e.shareId),
        shareTitle: s?.title ?? null,
        platform: s?.platform ?? null,
        linkStatus: s?.linkStatus ?? null,
        shareStatus: s?.status ?? null,
        evidence: e.evidence ?? null,
        contentConfidence: e.contentConfidence ?? null,
        edgeStatus: e.status
      }
    })
    return plain
  }

  /**
   * 编辑条目（管理端）：合并 patch 后若动到影响 groupKey 的字段（REKEY_FIELDS）则重算归并键；
   * 新键已被其他行占用 → 409（引导改用合并接口），未冲突才落 groupKey。
   * 查重口径：排除自身的全表 groupKey 单列批查后走纯函数 resolveAdminRekey 判定
   * （编辑是低频管理操作，全键集合量级可忽略，换取冲突判定逻辑可单测）。
   */
  async updateAdminItem(id: string, patch: Record<string, unknown>): Promise<Record<string, any>> {
    const row = await ShareItem.findOne({ where: { id } })
    if (!row) throw new BusinessError('条目不存在', 404)

    // 重键：仅 patch 携带键相关字段时才需要重算与查重（改 overview/海报等不必动键）
    const rekeyPatch: AdminRekeyPatch = {}
    for (const key of REKEY_FIELDS) {
      if (key in patch) (rekeyPatch as Record<string, unknown>)[key] = patch[key]
    }
    let groupKey = row.groupKey
    if (Object.keys(rekeyPatch).length) {
      const otherKeys = await ShareItem.findAll({
        where: { id: { [Op.ne]: id } },
        attributes: ['groupKey'],
        raw: true
      })
      const { groupKey: nextKey, conflict } = resolveAdminRekey(
        {
          title: row.title,
          kind: row.kind,
          seasonNumber: row.seasonNumber,
          externalSource: row.externalSource,
          externalId: row.externalId
        },
        rekeyPatch,
        row.groupKey,
        new Set(otherKeys.map((k: any) => String(k.groupKey)))
      )
      if (conflict) throw new BusinessError('同键条目已存在，请改用合并操作', 409)
      groupKey = nextKey
    }

    // 标题归一落库（与写路径 normTitle 同口径，防特殊空格造出不可见差异）
    const toUpdate: Record<string, unknown> = { ...patch, groupKey }
    if (typeof toUpdate.title === 'string') toUpdate.title = normTitle(toUpdate.title)
    await row.update(toUpdate)
    logInfo(`${this.logTag} updateAdminItem id=${id} groupKey=${row.groupKey} fields=${Object.keys(patch).join(',')}`)
    invalidateWorksCache()
    return row.get({ plain: true }) as Record<string, any>
  }

  /**
   * 覆盖式替换条目字段（TMDB 重匹配专用，2026-12-04）。
   *
   * 与 resolveItem 的「null 补齐 / 只升不降 / 取 max」严格分离：patch 里出现的字段一律写新值
   * （包括 null），未出现的字段保持原值。动到 REKEY_FIELDS 时走 resolveAdminRekey 重算并查冲突，
   * 新键已被别的条目占用则 409（引导改用合并）。调用方负责在事务内传入 transaction。
   */
  async replaceItemFields(
    id: string,
    patch: Record<string, unknown>,
    options?: { transaction?: Transaction }
  ): Promise<Record<string, any>> {
    const row = await ShareItem.findOne({ where: { id }, transaction: options?.transaction })
    if (!row) throw new BusinessError('条目不存在', 404)

    const allowed = [
      'title', 'kind', 'seasonNumber', 'externalSource', 'externalId',
      'originalTitle', 'year', 'releaseDate', 'posterPath', 'overview',
      'voteAverage', 'genres', 'extraMeta', 'matchStatus', 'matchConfidence',
      'verifiedAt', 'status'
    ] as const
    const toUpdate: Record<string, unknown> = {}
    for (const key of allowed) {
      if (!(key in patch)) continue
      toUpdate[key] = key === 'title' ? normTitle(String(patch[key] ?? '')) : patch[key]
    }

    const rekeyPatch: AdminRekeyPatch = {}
    for (const key of REKEY_FIELDS) {
      if (key in toUpdate) (rekeyPatch as Record<string, unknown>)[key] = toUpdate[key]
    }
    let groupKey = row.groupKey
    if (Object.keys(rekeyPatch).length) {
      const others = await ShareItem.findAll({
        where: { id: { [Op.ne]: id } },
        attributes: ['groupKey'],
        raw: true,
        transaction: options?.transaction
      })
      const { groupKey: nextKey, conflict } = resolveAdminRekey(
        {
          title: row.title,
          kind: row.kind,
          seasonNumber: row.seasonNumber,
          externalSource: row.externalSource,
          externalId: row.externalId
        },
        rekeyPatch,
        row.groupKey,
        new Set(others.map((o: any) => String(o.groupKey)))
      )
      if (conflict) throw new BusinessError('同键条目已存在，请改用合并操作', 409)
      groupKey = nextKey
    }

    await row.update({ ...toUpdate, groupKey }, { transaction: options?.transaction })
    logInfo(`${this.logTag} replaceItemFields id=${id} fields=${Object.keys(toUpdate).join(',')}`)
    return row.get({ plain: true }) as Record<string, any>
  }

  /**
   * 覆盖式替换绑定边字段（TMDB 重匹配专用）。
   * evidence 是整块替换：manual 显式写 false 可摘掉旧手动标记（mergeEdgeEvidence 做不到）。
   * itemId/shareId 不接受原地改（绑定身份变更必须删边+建边，由 rebindWithMask 统一处理）。
   */
  async replaceEdgeFields(
    edgeId: string,
    patch: {
      evidence?: ItemEvidence | null
      contentConfidence?: number | null
      status?: number
    },
    options?: { transaction?: Transaction }
  ): Promise<Record<string, any>> {
    const row = await ShareItemMap.findOne({ where: { id: edgeId }, transaction: options?.transaction })
    if (!row) throw new BusinessError('绑定边不存在', 404)

    const toUpdate: Record<string, unknown> = {}
    if ('evidence' in patch) {
      const e = patch.evidence
      if (!e || typeof e !== 'object') {
        toUpdate.evidence = null
      } else {
        const paths = (Array.isArray(e.paths) ? e.paths : [])
          .map(p => String(p ?? '').trim())
          .filter(Boolean)
          .slice(0, MAX_EVIDENCE_PATHS)
        toUpdate.evidence = {
          paths,
          ...(e.sizeHint ? { sizeHint: String(e.sizeHint) } : {}),
          ...(e.manual === true ? { manual: true } : {})
        }
      }
    }
    if ('contentConfidence' in patch) toUpdate.contentConfidence = patch.contentConfidence ?? null
    if ('status' in patch) toUpdate.status = patch.status ?? 0

    if (Object.keys(toUpdate).length) await row.update(toUpdate, { transaction: options?.transaction })
    return row.get({ plain: true }) as Record<string, any>
  }

  /**
   * 覆盖式写资源主绑定（TMDB 重匹配专用）。
   * tmdbMeta 必须是调用方读旧 JSON 合并后的完整对象；metaMatchStatus 由
   * resolveMetaMatchStatus(meta, 条目证据) 同步派生（2026-12-09：条目已识别即 matched）。
   * manualMatch/share.title 仅在 patch 显式携带时写入（现有 manualBind 会强制改这两列，本方法不会）。
   */
  async replaceShareBinding(
    shareId: string,
    patch: { tmdbMeta?: TmdbMetaColumn | null; manualMatch?: boolean; title?: string },
    options?: { transaction?: Transaction }
  ): Promise<void> {
    const exists = await Share.findOne({
      where: { id: shareId },
      attributes: ['id'],
      transaction: options?.transaction
    })
    if (!exists) throw new BusinessError('分享不存在', 404)

    const toUpdate: Record<string, unknown> = {}
    if ('tmdbMeta' in patch) {
      const meta = patch.tmdbMeta ?? null
      // 状态考虑条目证据（2026-12-09）：重匹配若只改主绑定、条目边仍在，
      // 不能把「条目已识别」的资源降级成 not_found
      const items = await this.listExternalMatchedItems(shareId, options?.transaction)
      toUpdate.tmdbMeta = meta
      toUpdate.metaMatchStatus = resolveMetaMatchStatus(meta, items)
    }
    if ('manualMatch' in patch) toUpdate.manualMatch = Boolean(patch.manualMatch)
    if ('title' in patch) toUpdate.title = normTitle(String(patch.title ?? ''))

    if (Object.keys(toUpdate).length) {
      await Share.update(toUpdate, { where: { id: shareId }, transaction: options?.transaction })
    }
  }

  /** 条目状态切换（0=正常 1=隐藏）：隐藏即从所有 C 端读路径消失（读路径本就过滤 status=0，无需改动） */
  async setItemStatus(id: string, status: number): Promise<Record<string, any>> {
    const row = await ShareItem.findOne({ where: { id } })
    if (!row) throw new BusinessError('条目不存在', 404)
    await row.update({ status })
    logInfo(`${this.logTag} setItemStatus id=${id} status=${status}`)
    invalidateWorksCache()
    return row.get({ plain: true }) as Record<string, any>
  }

  /**
   * 合并条目（管理端）：source 全部边过继到 target——uk(itemId,shareId) 无冲突直接建（status/evidence
   * 原样搬），冲突（target 已有同资源边）则 evidence 并集合并 + contentConfidence 空则补齐后更新旧边；
   * 过继完删 source 全部边 + source 行（hard delete，paranoid:false 本就无软删）。
   * 注意：source 的条目级元数据不回填 target（合并是「去重」不是「纠错」，与 e: 收编 t: 语义不同）。
   */
  async mergeItem(sourceId: string, targetId: string): Promise<{ movedEdges: number; target: Record<string, unknown> }> {
    if (!sourceId || !targetId) throw new BusinessError('缺少条目 id', 400)
    if (sourceId === targetId) throw new BusinessError('不能合并到自身', 400)
    const [source, target] = await Promise.all([
      ShareItem.findOne({ where: { id: sourceId } }),
      ShareItem.findOne({ where: { id: targetId } })
    ])
    if (!source) throw new BusinessError('源条目不存在', 404)
    if (!target) throw new BusinessError('目标条目不存在', 404)

    const sourceEdges = await ShareItemMap.findAll({ where: { itemId: sourceId } })
    let movedEdges = 0
    for (const edge of sourceEdges) {
      const [targetEdge, created] = await ShareItemMap.findOrCreate({
        where: { itemId: targetId, shareId: edge.shareId },
        defaults: {
          itemId: targetId,
          shareId: edge.shareId,
          evidence: edge.evidence ?? null,
          contentConfidence: edge.contentConfidence ?? null,
          status: edge.status
        }
      })
      if (!created) {
        // uk 冲突：同资源两边并存 → evidence 并集合并（mergeEdgeEvidence：paths 并集 + sizeHint 新优先旧兜底）
        const edgePatch: Record<string, unknown> = {}
        const merged = mergeEdgeEvidence(targetEdge.evidence ?? null, edge.evidence ?? null)
        if (JSON.stringify(merged) !== JSON.stringify(targetEdge.evidence ?? null)) edgePatch.evidence = merged
        if (targetEdge.contentConfidence === null && edge.contentConfidence !== null) {
          edgePatch.contentConfidence = edge.contentConfidence
        }
        if (Object.keys(edgePatch).length) await targetEdge.update(edgePatch)
      }
      movedEdges++
    }
    // 过继完删 source 边 + 行（先删边再删行，孤儿边零残留）
    await ShareItemMap.destroy({ where: { itemId: sourceId } })
    await source.destroy()
    logInfo(`${this.logTag} mergeItem source=${sourceId} target=${targetId} movedEdges=${movedEdges}`)
    invalidateWorksCache()
    return {
      movedEdges,
      target: { id: target.id, groupKey: target.groupKey, title: target.title }
    }
  }

  /** 删除条目（垃圾条目硬删）：先删全部边再删行，顺序保证无孤儿边 */
  async deleteItem(id: string): Promise<{ id: string }> {
    const row = await ShareItem.findOne({ where: { id } })
    if (!row) throw new BusinessError('条目不存在', 404)
    await ShareItemMap.destroy({ where: { itemId: id } })
    await row.destroy()
    logInfo(`${this.logTag} deleteItem id=${id} title=${row.title}`)
    invalidateWorksCache()
    return { id }
  }

  /**
   * 解绑单条边（管理端）：删该边；条目剩余边数=0 时连条目一起删（防孤儿垃圾条目）。
   * 边不存在不报错（幂等清理语义，返回 edgeRemoved=false）；条目不存在才 404。
   */
  async removeEdge(itemId: string, shareId: string): Promise<{ edgeRemoved: boolean; itemRemoved: boolean }> {
    const item = await ShareItem.findOne({ where: { id: itemId } })
    if (!item) throw new BusinessError('条目不存在', 404)
    const edge = await ShareItemMap.findOne({ where: { itemId, shareId } })
    let edgeRemoved = false
    if (edge) {
      await edge.destroy()
      edgeRemoved = true
    }
    let itemRemoved = false
    const remaining = await ShareItemMap.count({ where: { itemId } })
    if (remaining === 0) {
      await item.destroy()
      itemRemoved = true
    }
    if (edgeRemoved || itemRemoved) {
      logInfo(`${this.logTag} removeEdge itemId=${itemId} shareId=${shareId} edgeRemoved=${edgeRemoved} itemRemoved=${itemRemoved}`)
      invalidateWorksCache()
    }
    return { edgeRemoved, itemRemoved }
  }

  /**
   * 解绑残留清理（TmdbMetaService.unbindTmdb 调用）：删该资源的主绑定镜像边
   * （upsertPrimaryItem 产出、evidence=null 的边），再对「剩余边数=0」的条目硬删孤儿行。
   * 实测结论（dev 库 admin_project）：JSON 列 where evidence:null 可正常命中（Sequelize 生成
   * IS NULL，2118 条边中命中 2 条镜像边），无需 literal/内存过滤兜底。
   * 失败自吞仅告警（与 detachSharePrimaryEdge 同约定，不阻断解绑主流程）。
   */
  async cleanupPrimaryMirrorEdges(shareId: string): Promise<void> {
    try {
      const mirrors = await ShareItemMap.findAll({
        where: { shareId, evidence: null },
        attributes: ['id', 'itemId'],
        raw: true
      })
      if (!mirrors.length) return
      const itemIds = [...new Set(mirrors.map((m: any) => String(m.itemId)))]
      await ShareItemMap.destroy({ where: { id: { [Op.in]: mirrors.map((m: any) => String(m.id)) } } })
      // 镜像边所属条目可能仍有 works 边（同名条目既有主绑定又有清单证据），逐个确认后才删
      let orphanItems = 0
      for (const itemId of itemIds) {
        const rest = await ShareItemMap.count({ where: { itemId } })
        if (rest === 0) {
          await ShareItem.destroy({ where: { id: itemId } })
          orphanItems++
        }
      }
      logInfo(`${this.logTag} 解绑残留清理 shareId=${shareId.slice(0, 8)} 镜像边=${mirrors.length} 孤儿条目=${orphanItems}`)
      invalidateWorksCache()
    } catch (e) {
      logWarn(`${this.logTag} 解绑残留清理失败（不阻断主流程）shareId=${shareId}`, { error: (e as Error).message })
    }
  }
}

export const shareItemService = new ShareItemService()
