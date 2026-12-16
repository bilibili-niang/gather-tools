/**
 * 短剧封面截帧批量任务（2026-12-12）
 *
 * 复用 SequentialItemJob 骨架（互斥锁 / 后台异常兜底 / WS 进度 / 消息盒子回执），
 * 与 TmdbMetaService / RematchBatchService 结构一致。
 *
 * 筛选口径：夸克 + not_found + 未软删 + 文件树含带 fid 的 mp4 + 恰好 1 个条目边 + 条目无海报。
 * 逐条：从 fileTree 找第一个带 fid 的 mp4 节点 → generateFrameCover。单条失败不中断。
 * 结束统一失效聚合缓存（generateFrameCover 成功内部已失效，此处兜底覆盖「部分成功」场景）。
 */
import { Op, literal } from 'sequelize'
import { detailOnlyLogger } from '@/config/log4j'
import Share from '@/schema/share/Share'
import ShareItem from '@/schema/share/ShareItem'
import ShareItemMap from '@/schema/share/ShareItemMap'
import type { MessageLevel } from '@/repository/MessageRepository'
import CronConfigRepository from '@/repository/CronConfigRepository'
import { createShareTmdbEnrichEventKey } from '@/realtime/eventKey'
import { SequentialItemJob, type JobStart, type JobState } from '../shared/SequentialItemJob'
import { generateFrameCover, assertFrameCoverReady, pickFirstVideoFid } from './index'

/** 单批上限：逐条拉流+截帧+R2 上传，20 条已是时长/风控可接受边界 */
export const FRAME_COVER_BATCH_LIMIT = 20

/** 扫描游标：记录已处理到的最后一个 shareId（按 id 升序推进），避免失效/失败项卡死在批首。
 *  key 独立存 cron_config，不污染现有配置；resetCursor 可清零重扫全量。 */
const CURSOR_KEY = 'frame_cover_cursor'
const cursorRepo = new CronConfigRepository()

export interface FrameCoverJobState extends JobState {
  generated: number
  skipped: number
  failed: number
}

interface Candidate {
  id: string
  title: string
  fileTree: any
  fid: string | null
}

export class FrameCoverBatchService extends SequentialItemJob<FrameCoverJobState> {
  protected readonly logTag = '[FrameCoverBatch]'
  /** 复用 enrich topic：事件按 jobId 隔离，消息盒子 type 独立，零契约变更 */
  protected readonly eventKey = createShareTmdbEnrichEventKey
  /** 逐条间隔：拉流+截帧+上传，500ms 防夸克 cookie 风控 */
  protected readonly intervalMs = 500

  protected initState(total: number): Omit<FrameCoverJobState, 'jobId' | 'status'> {
    return { total, done: 0, generated: 0, skipped: 0, failed: 0 }
  }

  protected finishedPayload(state: FrameCoverJobState): Record<string, unknown> {
    return {
      jobId: state.jobId,
      total: state.total,
      generated: state.generated,
      skipped: state.skipped,
      failed: state.failed,
      ...(state.errorMessage ? { error: state.errorMessage } : {})
    }
  }

  protected finishedMessage(state: FrameCoverJobState): { level: MessageLevel; title: string; content: string } {
    const hasError = state.failed > 0 || Boolean(state.errorMessage)
    return {
      level: (hasError ? 'warning' : 'success') as MessageLevel,
      title: hasError ? '「短剧封面截帧」部分条目未完成' : '「短剧封面截帧」完成',
      content: `共 ${state.total} 条：生成封面 ${state.generated}，跳过 ${state.skipped}，失败 ${state.failed}`
    }
  }

  /**
   * 查询候选：夸克+not_found+未软删+含 mp4 文件树；再在应用层过滤「恰好 1 条目边 + 无海报 + 有 fid」。
   * SQL 层用 LIKE '%mp4%' 粗筛（fileTree JSON 文本），避免全表 JSON 解析；量级千级可接受。
   * 游标：只取 id > cursor 且按 id 升序——失效/失败项随游标推进被跳过，绝不卡在批首（否则 20 条永远原地打转）。
   */
  private async findCandidates(limit: number): Promise<Candidate[]> {
    const cursor = await cursorRepo.getJson<{ lastId: string }>(CURSOR_KEY, { lastId: '' })
    const where: Record<string, any> = {
      platform: 'QUARK',
      metaMatchStatus: 'not_found',
      deletedAt: { [Op.is]: null },
      fileTree: { [Op.ne]: null },
      // JSON 列转文本 LIKE：MySQL JSON 列需 CAST，literal 处理
      [Op.and]: [literal("CAST(`share`.`fileTree` AS CHAR) LIKE '%mp4%'")]
    }
    if (cursor.lastId) where.id = { [Op.gt]: cursor.lastId }
    const rows = await Share.findAll({
      where,
      attributes: ['id', 'title', 'fileTree'],
      order: [['id', 'ASC']],
      // 扫描窗口 = limit*5：预留单条目/无海报/无 fid 的过滤损耗；失效项由游标跳过不重复。
      limit: limit * 5,
      raw: true
    }) as any[]
    const out: Candidate[] = []
    // 游标推进到「最后检查的一行」：达标即停在该行；窗口内 0 合格也推进到窗口末行——
    // 三件事同时达成：合格项不丢失、失效项不重复、全失效时不会死循环卡批首。
    let lastScannedId = cursor.lastId
    for (const r of rows) {
      lastScannedId = String(r.id)
      const fid = pickFirstVideoFid(r.fileTree)
      if (!fid) continue
      const edges = await ShareItemMap.findAll({ where: { shareId: r.id }, attributes: ['itemId'], raw: true }) as any[]
      const itemIds = [...new Set(edges.map((e) => String(e.itemId)))]
      if (itemIds.length !== 1) continue
      const item = await ShareItem.findOne({
        where: { id: itemIds[0] }, attributes: ['posterPath'], raw: true
      }) as any
      if (item?.posterPath) continue
      out.push({ id: String(r.id), title: String(r.title || ''), fileTree: r.fileTree, fid })
      if (out.length >= limit) break
    }
    if (lastScannedId !== cursor.lastId) {
      await cursorRepo.setJson(CURSOR_KEY, { lastId: lastScannedId }, '短剧封面截帧扫描游标（按 id 升序，失效项跳过不重复）')
    }
    return out
  }

  /** 重置扫描游标（全量重新扫一遍；已生成封面的条目因 posterPath 非空天然跳过） */
  async resetCursor(): Promise<void> {
    await cursorRepo.setJson(CURSOR_KEY, { lastId: '' }, '短剧封面截帧扫描游标（已重置）')
  }

  /** 启动批量截帧任务（同步返回 jobId，进度走 WS） */
  async startFrameCoverJob(userId?: string): Promise<JobStart> {
    if (this.isRunning()) return this.onConflictRunning()
    // 前置校验：凭据 + ffmpeg，失败同步抛出（不启动任务）
    await assertFrameCoverReady()
    const candidates = await this.findCandidates(FRAME_COVER_BATCH_LIMIT)
    if (!candidates.length) return { jobId: '', total: 0, reused: false }

    const job = this.startLocked(
      candidates.length,
      userId ? { userId, type: 'short-drama-frame-cover', label: '短剧封面截帧' } : undefined
    )
    this.guard(job, () => this.runJob(job, candidates))
    return { jobId: job.jobId, total: job.total, reused: false }
  }

  /** 指定 shareId 列表的单条/小批入口（管理端手动触发） */
  async startFrameCoverForIds(ids: string[], userId?: string): Promise<JobStart> {
    if (this.isRunning()) return this.onConflictRunning()
    await assertFrameCoverReady()
    const uniq = [...new Set(ids.filter(Boolean))]
    if (!uniq.length) return { jobId: '', total: 0, reused: false }
    const rows = await Share.findAll({
      where: { id: { [Op.in]: uniq } }, attributes: ['id', 'title', 'fileTree'], raw: true
    }) as any[]
    const candidates: Candidate[] = rows
      .map((r) => ({ id: String(r.id), title: String(r.title || ''), fileTree: r.fileTree, fid: pickFirstVideoFid(r.fileTree) }))
      .filter((c) => c.fid)
    if (!candidates.length) return { jobId: '', total: 0, reused: false }

    const job = this.startLocked(
      candidates.length,
      userId ? { userId, type: 'short-drama-frame-cover', label: '短剧封面截帧' } : undefined
    )
    this.guard(job, () => this.runJob(job, candidates))
    return { jobId: job.jobId, total: job.total, reused: false }
  }

  private async runJob(job: FrameCoverJobState, candidates: Candidate[]): Promise<void> {
    detailOnlyLogger.info(`[FrameCoverBatch] 任务启动 jobId=${job.jobId} 共 ${candidates.length} 条`)
    for (const c of candidates) {
      let outcome: 'generated' | 'skipped' | 'failed' = 'failed'
      try {
        const result = await generateFrameCover(c.id, c.fid!)
        if (result.ok) { outcome = 'generated'; job.generated++ }
        else { outcome = 'skipped'; job.skipped++ }
      } catch (e: any) {
        detailOnlyLogger.warn(
          `[FrameCoverBatch] 单条失败 jobId=${job.jobId} id=${String(c.id).slice(0, 8)}: ${String(e?.message ?? e).slice(0, 120)}`
        )
        job.failed++
      }
      job.done++
      await this.publishProgress(job, {
        jobId: job.jobId, current: job.done, total: candidates.length,
        id: c.id, title: c.title, outcome,
        summary: { generated: job.generated, skipped: job.skipped, failed: job.failed }
      })
      if (job.done < candidates.length) await new Promise((r) => setTimeout(r, this.intervalMs))
    }
    detailOnlyLogger.info(
      `[FrameCoverBatch] 任务完成 jobId=${job.jobId} 生成=${job.generated} 跳过=${job.skipped} 失败=${job.failed}`
    )
    await this.publishFinished(job)
  }
}

export const frameCoverBatchService = new FrameCoverBatchService()
