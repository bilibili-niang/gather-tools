/**
 * ItemEnrichJob - 条目批量 TMDB 刮削异步任务（条目管理页多选触发）
 *
 * 对 share_item 逐条跑 TmdbMetaService.enrichByTitle（multi 搜索 + 标题相似度守卫 + LRU/DB 双缓存），
 * 命中回填元数据（海报/评分/年份/简介/genres + externalSource/externalId），未命中记 notFound。
 * 需求：.docs/09-29/条目批量TMDB刮削需求.md
 *
 * 状态只升不降（verified > matched > pending/notFound）：verified 跳过不复刮；
 * matched 重刮未命中保持 matched；pending 未命中降记 notFound；title/kind/seasonNumber/groupKey 不动。
 */

import { tmdbMetaService } from '../TmdbMetaService'
import { normalizeMatchQuery } from '@/service/Share/ItemAutoMatchService/cleanTitle'
import { isBlindspotNotFound, isRecoverableNotFound } from '@/service/Share/shared/recoverableNotFound'
import ShareItem from '@/schema/share/ShareItem'
import { info as logInfo, error as logError } from '@/config/log4j'
import { createShareItemEnrichEventKey } from '@/realtime/eventKey'
import { SequentialItemJob, type JobStart, type JobState, type JobOwner } from '../shared/SequentialItemJob'

export interface ItemEnrichJobState extends JobState {
  enriched: number
  notFound: number
  skipped: number
  failed: number
}

/** matchStatus 秩：状态只升不降（verified > matched > pending/notFound，与 share-item-backfill apply 脚本同口径） */
const MATCH_RANK: Record<string, number> = { verified: 3, matched: 2, pending: 1, notFound: 1 }

/** 单次刮削条目上限（多选防呆；单条 1-2s，500 条约 15 分钟封顶） */
export const ITEM_ENRICH_MAX = 500

/**
 * CJK 主体段：从混排标题里取最长的纯中文段（≥2 字），作为兜底搜索变体（2026-12-07）。
 * 多语种混排（中英/中韩/中日）整串送 TMDB 常 0 命中，单独中文段能命中
 * （实测「鸟女 Sisters in Arms」整串 0、单独「鸟女」命中 11 条）。
 * 只取 CJK 统一表意文字，假名/谚文/西里尔/拉丁均不进段——避免「東京リベンジ」这类
 * 日文汉字段把假名一起带进查询词。
 */
export function cjkPrimarySegment(q: string): string {
  const segs: string[] = String(q ?? '').match(/[\u4e00-\u9fff]{2,}/g) || []
  return segs.sort((a, b) => b.length - a.length)[0] || ''
}

/**
 * 条目标题 → 搜索变体队列（原题优先）。
 * excel 站长名称常带「S1-S5 / 第1-5季 / 1-5 / +电影版 / 合集」等杂尾，cleanTitle 只剥发行噪声不剥这些，
 * 原样搜 TMDB 基本不命中。规则保守：只剥确定性的季数/范围/加号杂尾，剥后长度 <2 丢弃，
 * 防「2012」「11.22.63」这类本身含数字的标题被误伤（不以范围/季数结尾则不动）。
 */
export function deriveTitleVariants(title: string): string[] {
  // 2026-12-07 未识别治理：原题常带技术词/站点水印/HTML 实体（「钢琴家 HDR」
  // 「冲锋车 Two Thumbs Up 2015 -AilMWeb」），原样搜 TMDB 必空。先过强清洗作为首选变体。
  const normalized = normalizeMatchQuery(title)
  const cleaned = normalized.query
  const prefixVariant = normalized.prefixVariant
  const variants: string[] = cleaned && cleaned !== title.trim() ? [cleaned, title] : [title]
  if (prefixVariant && !variants.includes(prefixVariant)) variants.push(prefixVariant)
  const t = title.trim()
  const stripped = t
    .replace(/\s*(第[0-9一二三四五六七八九十]{1,3}\s*[-~—至]\s*[0-9一二三四五六七八九十]{1,3})?[季部]\s*(完结|全[0-9一二三四五六七八九十]{1,4})?$/g, '')
    .replace(/\s*[Ss]\d{1,2}\s*([-—~至]\s*[Ee]?\d{1,3})?\s*$/g, '')
    .replace(/\s*\d{1,4}\s*[-~—至]\s*\d{1,4}$/g, '')
    .replace(/\s*[+＋].*$/g, '')
    .replace(/\s*(系列|合集|大全|精选)$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
  if (stripped.length >= 2 && stripped !== t) variants.push(stripped)
  // 2026-12-07 下一轮：CJK 主体段兜底（放最后——整串通常更精确，且实测存在
  // 「看不见的城市」「不要抬头」整串命中而 CJK 段不中的反例，命中即停保证零倒退）。
  const cjk = cjkPrimarySegment(cleaned)
  if (cjk && cjk !== cleaned && !variants.includes(cjk)) variants.push(cjk)
  return variants
}

export default class ItemEnrichJob extends SequentialItemJob<ItemEnrichJobState> {
  protected readonly logTag = '[ItemEnrich]'
  protected readonly eventKey = createShareItemEnrichEventKey
  /** TMDB 外网限速节奏；重复标题走缓存也会等间隔（简单优先） */
  protected readonly intervalMs = 300

  /**
   * 筛选可恢复的 notFound 条目 ID（2026-12-07 未识别治理；2026-12-08 追加无噪声盲区）
   *
   * 默认只捞"标题带可剥离噪声"的 notFound——弱清洗受害者的特征；纯标题问题
   * （真实 TMDB 无此作品）不会被捞进来，避免全量 24k 重搜打爆搜索源。
   * includeBlindspot=true 时额外纳入"标题干净却创建即 notFound"的盲区条目，
   * 仅作用于 kind∈{movie,tv}（非影视标题在谓词层已排除），默认关闭保持既有行为。
   * 分批返回供管理端确认后触发 startEnrich（重刮本身是异步任务）。
   */
  async listRecoverableNotFound(limit: number, kind?: 'movie' | 'tv', offset = 0, includeBlindspot = false): Promise<Array<{ id: string; title: string; cleanedTitle: string }>> {
    const where: Record<string, unknown> = { matchStatus: 'notFound', status: 0 }
    if (kind) where.kind = kind
    else if (includeBlindspot) where.kind = ['movie', 'tv'] // 盲区模式限定影视两类，排除 comic/music/game
    const rows = await ShareItem.findAll({
      where,
      attributes: ['id', 'title', 'kind'],
      order: [['createdAt', 'ASC']],
      raw: true
    }) as Array<{ id: string; title: string; kind: string }>
    const safeOffset = Math.max(0, Math.floor(offset))
    const end = safeOffset + Math.max(1, limit)
    const out: Array<{ id: string; title: string; cleanedTitle: string }> = []
    for (const row of rows) {
      const ok = isRecoverableNotFound(row.title) || (includeBlindspot && isBlindspotNotFound(row.title))
      if (!ok) continue
      out.push({ id: String(row.id), title: row.title, cleanedTitle: normalizeMatchQuery(row.title).query })
      if (out.length >= end) break
    }
    // 运维分批重刮需要翻过长尾里已处理的失败条目，按可恢复结果集分页（不是按原始 notFound 分页）
    return out.slice(safeOffset, end)
  }

  async startEnrich(ids: string[], owner?: JobOwner): Promise<JobStart> {
    if (this.isRunning()) return this.onConflictRunning() as JobStart

    const rows = await ShareItem.findAll({ where: { id: ids } })
    if (!rows.length) return { jobId: '', total: 0, reused: false }

    const job = this.startLocked(rows.length, owner)
    logInfo(`${this.logTag} 任务启动 jobId=${job.jobId} 共 ${rows.length} 条`)
    this.guard(job, () => this.runJob(job, rows))
    return { jobId: job.jobId, total: job.total, reused: false }
  }

  private async runJob(job: ItemEnrichJobState, rows: any[]): Promise<void> {
    for (const [index, item] of rows.entries()) {
      let outcome: 'enriched' | 'notFound' | 'skipped' | 'failed'
      try {
        outcome = await this.enrichOne(item)
      } catch (err: unknown) {
        logError(`${this.logTag} 条目刮削失败 id=${item.id} title=${item.title}: ${(err as Error)?.message}`)
        outcome = 'failed'
      }
      job[outcome]++
      job.done = index + 1

      await this.publishProgress(job, {
        jobId: job.jobId,
        current: job.done,
        total: job.total,
        item: { title: item.title },
        enriched: job.enriched,
        notFound: job.notFound,
        skipped: job.skipped,
        failed: job.failed
      })
      if (index < rows.length - 1) await this.sleep()
    }
    await this.publishFinished(
      job,
      `刮削完成: 成功 ${job.enriched} / 未命中 ${job.notFound} / 跳过 ${job.skipped} / 失败 ${job.failed}，共 ${job.total}`
    )
  }

  /** 单条刮削 + 回填；返回结果归类。标题带季数/杂尾时逐个变体重试（原题优先） */
  private async enrichOne(item: any): Promise<'enriched' | 'notFound' | 'skipped' | 'failed'> {
    // verified 已校验复用，不覆盖；非影视类型 enrichByTitle 不适用
    if (item.matchStatus === 'verified') return 'skipped'
    if (item.kind !== 'movie' && item.kind !== 'tv') return 'skipped'

    let meta: Awaited<ReturnType<typeof tmdbMetaService.enrichByTitle>> | null = null
    for (const variant of deriveTitleVariants(item.title)) {
      meta = await tmdbMetaService.enrichByTitle(variant)
      if (meta.tmdbId > 0 && !meta.notFound) break
    }

    if (meta && meta.tmdbId > 0 && !meta.notFound) {
      const patch: Record<string, unknown> = {
        externalSource: 'tmdb',
        externalId: String(meta.tmdbId),
        matchConfidence: 0.8,
        originalTitle: meta.originalTitle ?? null,
        year: meta.year ?? null,
        releaseDate: meta.releaseDate ?? null,
        posterPath: meta.posterPath ?? null,
        overview: meta.overview || null,
        voteAverage: meta.voteAverage ?? null,
        genres: meta.genres ?? [],
        originCountries: meta.originCountry ?? []
      }
      // 状态只升不降：verified 已在上面跳过；matched 保持 matched，pending/notFound 升 matched
      patch.matchStatus = (MATCH_RANK[item.matchStatus] ?? 1) >= MATCH_RANK.matched ? item.matchStatus : 'matched'
      await item.update(patch)
      return 'enriched'
    }

    // 未命中：matched 保持（不降），pending/notFound 记 notFound（防反复空查的轻量标记）
    const next = (MATCH_RANK[item.matchStatus] ?? 1) >= MATCH_RANK.matched ? item.matchStatus : 'notFound'
    if (next !== item.matchStatus) await item.update({ matchStatus: next })
    return 'notFound'
  }

  protected initState(total: number): Omit<ItemEnrichJobState, 'jobId' | 'status'> {
    return { total, done: 0, enriched: 0, notFound: 0, skipped: 0, failed: 0 }
  }

  protected finishedPayload(state: ItemEnrichJobState): Record<string, unknown> {
    return { total: state.total, enriched: state.enriched, notFound: state.notFound, skipped: state.skipped, failed: state.failed }
  }

  protected finishedMessage(state: ItemEnrichJobState) {
    const summary = `成功 ${state.enriched} / 未命中 ${state.notFound} / 跳过 ${state.skipped} / 失败 ${state.failed}，共 ${state.total} 条`
    if (state.errorMessage) {
      return { level: 'error' as const, title: '条目刮削任务异常中断', content: `${summary}；中断原因：${state.errorMessage}` }
    }
    const level = state.failed > 0 ? ('warning' as const) : ('success' as const)
    return { level, title: '条目 TMDB 刮削完成', content: summary }
  }
}

export const itemEnrichJob = new ItemEnrichJob()
