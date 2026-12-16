/**
 * ItemLlmMatchJob - 条目维度「LLM 识别并匹配」异步任务（条目管理页多选触发，2026-12-10）
 *
 * 与 ItemEnrichJob（纯正则 deriveTitleVariants、只补元数据不改标题）严格区分：
 *   - 本任务先经 LLM 从「条目标题 + 成员资源文件树证据」还原标准片名（identifyTitle），
 *     再送 TMDB 搜索（enrichByTitle 含相似度守卫/泛词闸门），命中后**纠正标题与类型**并完成匹配
 *   - 写回在条目维度原地处理，完全不碰 share_item_map 绑定边：
 *       · 无同键条目 → replaceItemFields 原地升级（title/kind/externalId/元数据/matchStatus，自动 rekey，workId 不变）
 *       · 有同键条目 A → mergeItem(B.id, A.id) 事实合并（B 的边过继到 A，删 B 行；数据去重）
 *   - 不复用资源维度 rebindWithMask：其 purge 会摘掉合集资源上其它合法条目的边，误伤数据
 *
 * 需求：.docs/12-10/条目页LLM识别并匹配方案.md
 */
import { Op } from 'sequelize'
import ShareItem from '@/schema/share/ShareItem'
import ShareItemMap from '@/schema/share/ShareItemMap'
import Share from '@/schema/share/Share'
import { info as logInfo, error as logError } from '@/config/log4j'
import { identifyTitle } from '@/service/Share/AiReviewService/titleIdentify'
import { buildTreeEvidenceText } from '@/service/Share/AiReviewService/treeEvidence'
import { detectTreeContentKind } from '@/service/Share/AiReviewService/treeKind'
import { enrichByTitleMultiSource } from '@/service/Share/MetaProvider/multiSourceEnrich'
import { itemGroupKey } from '@/service/Share/shared/itemGroupKey'
import { invalidateWorksCache } from '@/service/Share/shared/worksCache'
import { shareItemService } from '@/service/Share/ItemService'
import { createShareItemEnrichEventKey } from '@/realtime/eventKey'
import { SequentialItemJob, type JobStart, type JobState, type JobOwner } from '@/service/Share/shared/SequentialItemJob'

export interface ItemLlmMatchJobState extends JobState {
  matched: number
  merged: number
  notFound: number
  skipped: number
  failed: number
}

/** 单条识别过程（落 app_log 供消息盒子明细回查，2026-12-10） */
export interface LlmMatchDetail {
  query: string | null
  source: 'llm' | 'fallback' | null
  confidence: number
  reason: string
  evidence: string[]
  tmdbTitle: string | null
  tmdbId: number | null
  mediaType: 'movie' | 'tv' | null
}

const emptyDetail = (): LlmMatchDetail => ({
  query: null, source: null, confidence: 0, reason: '', evidence: [],
  tmdbTitle: null, tmdbId: null, mediaType: null
})

/**
 * 逐条日志行格式化（纯函数，供单测）。协议对齐前端 messageParser：
 *   `[ItemLlmMatch] jobId=<jobId> [N/M] <原标题> → <query> [llm/0.92] TMDB:名(tv/123) matched reason=...`
 * - tag 必须在行首（dbAppender.extractCategory 从 `[xxx]` 提取 category）
 * - jobId 放序号之前：messageParser 的 `[N/M]` 正则无 ^ 锚点，从序号起提取正文，
 *   jobId 不进展示文本；同时用于 taskLog 的同 category 并发隔离
 * - 不写 `id=`：条目 id 会被 taskLog 的 titles 回填误当资源 id，显示「资源 xxxxxxxx」
 * - reason 置末：messageParser 的 `reason=(.*)$` 取到行尾
 */
export function formatLlmMatchLogLine(
  jobId: string,
  current: number,
  total: number,
  title: string,
  outcome: string,
  detail: LlmMatchDetail
): string {
  // 片名/依据里若含协议触发词会被 messageParser 误判为 start/finish 行，统一剥掉
  const sanitize = (s: string) => String(s ?? '').replace(/任务启动|已开始|任务完成|导入完成|刮削完成|检测完成|刷新完成/g, '').slice(0, 120)
  const source = detail.source ? `[${detail.source}/${detail.confidence.toFixed(2)}]` : ''
  const tmdb = detail.tmdbId ? ` TMDB:${sanitize(detail.tmdbTitle ?? '-')}(${detail.mediaType ?? '-'}/${detail.tmdbId})` : ''
  const evidence = detail.evidence.length ? ` evidence=${detail.evidence.slice(0, 3).map(sanitize).join('|')}` : ''
  return `[ItemLlmMatch] jobId=${jobId} [${current}/${total}] ${sanitize(title)} → ${sanitize(detail.query ?? '-')} ${source}${tmdb} ${outcome}${evidence} reason=${sanitize(detail.reason || '-')}`
}

/** 单次上限：逐条 LLM + 两次 TMDB 请求，50 条是成本/时长可接受边界 */
export const ITEM_LLM_MATCH_MAX = 50

/** 反查到的文件树证据最大字符数（防整树灌入 LLM） */
const TREE_EVIDENCE_MAX = 3000

/**
 * 由外部源命中 + 原条目的季号构造目标 groupKey（纯函数，供单测）。
 * movie/tv 分 ID 空间——mediaType 以搜索结果为准，不用 LLM 猜测值。
 * 2026-12-12 多源泛化：source 默认 tmdb 保持旧调用兼容，youku/bangumi 等源直传。
 */
export function buildTargetGroupKey(
  externalId: number,
  mediaType: 'movie' | 'tv',
  seasonNumber: number,
  source = 'tmdb'
): string {
  return itemGroupKey({
    title: '', // e: 键不看标题（itemGroupKey 有正外部 ID 时忽略 title）
    kind: mediaType,
    seasonNumber,
    externalSource: source,
    externalId: String(externalId)
  })
}

/**
 * 构造条目升级 patch（纯函数，供单测）：身份字段必写，元数据字段仅 TMDB 有值时写——
 * 覆盖式 replaceItemFields 下保证「数据只增不减」，TMDB 缺字段不清空条目已有元数据。
 */
export function buildLlmMatchPatch(
  meta: { title?: string; mediaType?: string; originalTitle?: string; year?: number; releaseDate?: string; posterPath?: string; overview?: string; voteAverage?: number; genres?: string[] },
  mediaType: 'movie' | 'tv',
  externalId: number,
  query: string,
  confidence: number,
  source = 'tmdb'
): Record<string, unknown> {
  const patch: Record<string, unknown> = {
    title: String(meta.title ?? query),
    kind: mediaType,
    // 2026-12-12 多源泛化：不再是写死 tmdb，用命中源（youku/bangumi/douban/tmdb）
    externalSource: source,
    externalId: String(externalId),
    matchStatus: 'matched',
    matchConfidence: confidence > 0 ? confidence : 0.8
  }
  if (meta.originalTitle) patch.originalTitle = meta.originalTitle
  if (meta.year) patch.year = meta.year
  if (meta.releaseDate) patch.releaseDate = meta.releaseDate
  if (meta.posterPath) patch.posterPath = meta.posterPath
  if (meta.overview) patch.overview = meta.overview
  if (typeof meta.voteAverage === 'number' && meta.voteAverage > 0) patch.voteAverage = meta.voteAverage
  if (Array.isArray(meta.genres) && meta.genres.length) patch.genres = meta.genres
  return patch
}

export default class ItemLlmMatchJob extends SequentialItemJob<ItemLlmMatchJobState> {
  protected readonly logTag = '[ItemLlmMatch]'
  /** WS 复用 item-enrich topic：事件按 jobId 隔离，零契约改动；
   *  本任务 summary 形状独立（matched/merged/notFound/skipped/failed），前端按 msgKey 区分解析 */
  protected readonly eventKey = createShareItemEnrichEventKey
  protected readonly intervalMs = 300

  async startMatch(ids: string[], owner?: JobOwner): Promise<JobStart> {
    if (this.isRunning()) return this.onConflictRunning() as JobStart
    const uniqueIds = [...new Set(ids.filter(Boolean))]
    if (!uniqueIds.length) return { jobId: '', total: 0, reused: false }

    const rows = await ShareItem.findAll({ where: { id: uniqueIds } })
    if (!rows.length) return { jobId: '', total: 0, reused: false }

    const job = this.startLocked(rows.length, owner)
    logInfo(`${this.logTag} 任务启动 jobId=${job.jobId} 共 ${rows.length} 条 operator=${owner?.userId ?? '-'}`)
    this.guard(job, () => this.runJob(job, rows))
    return { jobId: job.jobId, total: job.total, reused: false }
  }

  private async runJob(job: ItemLlmMatchJobState, rows: any[]): Promise<void> {
    for (const [index, item] of rows.entries()) {
      let outcome: 'matched' | 'merged' | 'notFound' | 'skipped' | 'failed'
      let detail: LlmMatchDetail = emptyDetail()
      try {
        const result = await this.matchOne(item)
        outcome = result.outcome
        detail = result.detail
      } catch (err: unknown) {
        logError(`${this.logTag} 单条失败 id=${String(item.id).slice(0, 8)} title=${item.title}: ${(err as Error)?.message}`)
        outcome = 'failed'
        detail = { ...emptyDetail(), reason: `执行异常：${(err as Error)?.message ?? String(err)}` }
      }
      job[outcome]++
      job.done = index + 1

      // 逐条日志落 app_log：LLM 的 query/置信度/识别依据/证据 + TMDB 命中 + 写回结果，
      // 供消息盒子「展开明细」回查（2026-12-10 用户反馈：LLM 任务看不到思考过程）
      logInfo(formatLlmMatchLogLine(job.jobId, job.done, job.total, String(item.title ?? ''), outcome, detail))

      await this.publishProgress(job, {
        jobId: job.jobId,
        current: job.done,
        total: job.total,
        item: { title: item.title },
        outcome,
        query: detail.query,
        detail: {
          source: detail.source,
          confidence: detail.confidence,
          reason: detail.reason,
          evidence: detail.evidence,
          tmdbTitle: detail.tmdbTitle,
          tmdbId: detail.tmdbId
        },
        summary: {
          matched: job.matched,
          merged: job.merged,
          notFound: job.notFound,
          skipped: job.skipped,
          failed: job.failed
        }
      })
      if (index < rows.length - 1) await this.sleep()
    }

    // 写后统一失效（用户口径：数据正确优先，不做细粒度失效）
    invalidateWorksCache()
    await this.publishFinished(
      job,
      `识别完成: 纠正 ${job.matched} / 合并 ${job.merged} / 未找到 ${job.notFound} / 跳过 ${job.skipped} / 失败 ${job.failed}，共 ${job.total}`
    )
  }

  /**
   * 单条识别 + 匹配 + 写回。verified 跳过（已人工校验，LLM 不覆盖）。
   */
  private async matchOne(item: any): Promise<{ outcome: 'matched' | 'merged' | 'notFound' | 'skipped'; detail: LlmMatchDetail }> {
    if (item.matchStatus === 'verified') {
      return { outcome: 'skipped', detail: { ...emptyDetail(), reason: '已人工校验（verified），LLM 不覆盖' } }
    }

    // ① 反查成员资源，取一个带 fileTree 的资源作为证据（主绑定边优先，evidence 边兜底）
    const evidence = await this.findTreeEvidence(String(item.id))
    const tree = evidence?.fileTree?.tree ?? null

    // ② LLM 片名识别（失败内部降级清洗，不阻断）
    const identification = await identifyTitle({
      title: String(item.title ?? ''),
      platform: evidence?.platform ?? '',
      treeEvidenceText: buildTreeEvidenceText(tree, String(item.title ?? '')).slice(0, TREE_EVIDENCE_MAX),
      treeKind: detectTreeContentKind(tree)
    })
    const query = identification.query
    const detail: LlmMatchDetail = {
      query,
      source: identification.source,
      confidence: identification.confidence,
      reason: identification.reason,
      evidence: identification.evidence ?? [],
      tmdbTitle: null,
      tmdbId: null,
      mediaType: null
    }
    // LLM 不可用降级到正则清洗（confidence 固定 0.3）：脏标题正则洗不动，送 TMDB 也是空耗配额。
    // 这类计 skipped（而非 notFound），完成消息里与「TMDB 确实没收录」区分，避免运营误判。
    if (!query || identification.source === 'fallback') {
      return { outcome: 'skipped', detail }
    }

    // ③ 多源搜索（2026-12-12 根因修复）：TMDB → youku → bangumi → douban，
    //    TMDB 含持久缓存与相似度守卫，兜底源过 titleSimilarity 守卫，全源未中才 notFound。
    //    用 LLM 还原的标准片名 query（如「喜人奇妙夜3」），不再因 TMDB 单源未收录而失败。
    const hit = await enrichByTitleMultiSource(query, identification.mediaType)
    if (!hit) {
      detail.reason = `${detail.reason || 'LLM 识别'}；TMDB/优酷/Bangumi/豆瓣 均未命中搜索词「${query}」`.slice(0, 200)
      return { outcome: 'notFound', detail }
    }
    const meta = hit.meta
    const source = hit.source

    const externalId = Number(meta.tmdbId)
    const mediaType = meta.mediaType === 'tv' ? 'tv' : 'movie'
    detail.tmdbId = externalId
    detail.mediaType = mediaType
    detail.tmdbTitle = String(meta.title ?? query)
    const season = Number(item.seasonNumber) > 0 ? Number(item.seasonNumber) : 0

    // ④ 目标 groupKey（与全局 e: 键口径一致，movie/tv 分 ID 空间；source 随命中源泛化）
    const targetKey = buildTargetGroupKey(externalId, mediaType, season, source)

    // ⑤ 查同键条目：有则合并（事实去重），无则原地升级
    const existing = await ShareItem.findOne({
      where: { groupKey: targetKey },
      attributes: ['id'],
      raw: true
    }) as { id: string } | null

    if (existing && String(existing.id) !== String(item.id)) {
      // 撞键：B 的边过继到 A、删 B 行。A 已是外部源标准条目，元数据齐全，不回填 B 的脏元数据
      await shareItemService.mergeItem(String(item.id), String(existing.id))
      detail.reason = `${detail.reason || 'LLM 识别'}；命中同键条目已存在，合并至 ${String(existing.id).slice(0, 8)}`.slice(0, 200)
      return { outcome: 'merged', detail }
    }

    // 覆盖式写只放「有值」字段：命中源缺失的元数据不覆盖条目已有值（数据正确优先）。
    // 身份字段必写（标题/类型/外部ID/状态），元数据字段仅在命中源返回有效值时写。
    const patch = buildLlmMatchPatch(meta, mediaType, externalId, query, identification.confidence, source)
    // replaceItemFields 覆盖式写 + 自动 rekey；不动 workId（详情页 URL 恒定），不动绑定边
    await shareItemService.replaceItemFields(String(item.id), patch)
    detail.reason = `${detail.reason || 'LLM 识别'}；标题已纠正为「${detail.tmdbTitle}」`.slice(0, 200)
    return { outcome: 'matched', detail }
  }

  /**
   * 反查条目的成员资源，返回一个带 fileTree 的资源（主绑定边 evidence=null 优先）。
   * 条目维度无 fileTree，树证据只能从资源侧取——这是识别质量的关键输入。
   */
  private async findTreeEvidence(itemId: string): Promise<{ platform: string; fileTree: any } | null> {
    const edges = await ShareItemMap.findAll({
      where: { itemId },
      attributes: ['shareId', 'evidence'],
      raw: true
    }) as Array<{ shareId: string; evidence: any }>
    if (!edges.length) return null
    // 主绑定边（evidence=null）优先，evidence 富化边兜底
    const sorted = [...edges].sort((a, b) => (a.evidence == null ? -1 : 1) - (b.evidence == null ? -1 : 1))
    const shareIds = sorted.map(e => String(e.shareId))
    const shares = await Share.findAll({
      where: { id: { [Op.in]: shareIds } },
      attributes: ['id', 'platform', 'fileTree'],
      raw: true
    }) as Array<{ id: string; platform: string; fileTree: any }>
    // 按主绑定边优先级排序取第一个有树的
    const byId = new Map(shares.map(s => [String(s.id), s]))
    for (const sid of shareIds) {
      const s = byId.get(sid)
      if (s?.fileTree?.tree) return s
    }
    return null
  }

  protected initState(total: number): Omit<ItemLlmMatchJobState, 'jobId' | 'status'> {
    return { total, done: 0, matched: 0, merged: 0, notFound: 0, skipped: 0, failed: 0 }
  }

  protected finishedPayload(state: ItemLlmMatchJobState): Record<string, unknown> {
    return {
      total: state.total,
      matched: state.matched,
      merged: state.merged,
      notFound: state.notFound,
      skipped: state.skipped,
      failed: state.failed
    }
  }

  protected finishedMessage(state: ItemLlmMatchJobState) {
    const summary = `纠正 ${state.matched} / 合并 ${state.merged} / 未找到 ${state.notFound} / 跳过 ${state.skipped} / 失败 ${state.failed}，共 ${state.total} 条`
    if (state.errorMessage) {
      return { level: 'error' as const, title: 'LLM 识别并匹配任务异常中断', content: `${summary}；中断原因：${state.errorMessage}` }
    }
    const level = state.failed > 0 ? ('warning' as const) : ('success' as const)
    return { level, title: 'LLM 识别并匹配完成', content: summary }
  }
}

export const itemLlmMatchJob = new ItemLlmMatchJob()
