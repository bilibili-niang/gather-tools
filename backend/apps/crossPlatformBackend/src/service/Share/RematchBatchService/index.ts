/**
 * ShareRematchBatchService —— 跨作品组批量 TMDB 重匹配（2026-12-05，P3）
 *
 * 与 TmdbMetaService 的 batch-ids 富化严格区分：
 * - 富化只处理空 meta、跳过 manualMatch；本服务按 forceRematch 显式覆盖锁定资源
 * - 富化是「标题匹配采信」；本服务逐条走 LLM 片名识别 → TMDB 搜索 → rebindWithMask 事务写回
 * - WS 事件复用 enrich topic（事件按 jobId 隔离，不会串任务；避免新增契约常量四处联动），
 *   消息盒子 type 独立为 tmdb-rematch，进度文案标明「批量重匹配」
 *
 * 复用 SequentialItemJob 骨架：互斥锁 / 后台异常兜底 / 进度 WS / 消息盒子开始·进度·结束回执。
 */
import { detailOnlyLogger } from '@/config/log4j'
import { identifyTitle } from '@/service/Share/AiReviewService/titleIdentify'
import { buildTreeEvidenceText } from '@/service/Share/AiReviewService/treeEvidence'
import { detectTreeContentKind } from '@/service/Share/AiReviewService/treeKind'
import { tmdbMetaService } from '@/service/Share/TmdbMetaService'
import { metaMatchService, type RebindFieldMask } from '@/service/Share/MetaMatchService'
import ShareRepository from '@/repository/ShareRepository'
import type { MessageLevel } from '@/repository/MessageRepository'
import { createShareTmdbEnrichEventKey } from '@/realtime/eventKey'
import { SequentialItemJob, type JobStart, type JobState } from '../shared/SequentialItemJob'
export { normalizeRematchFieldMask } from './fieldMask'

/** 批量识别上限：逐条 LLM + 两次 TMDB 请求，50 条已是成本/时长可接受边界 */
export const REMATCH_BATCH_LIMIT = 50

/** 批量重匹配逐条任务计数器 */
export interface RematchJobState extends JobState {
  matched: number
  skipped: number
  notFound: number
  failed: number
}

interface RematchRow {
  id: string
  title: string
  platform: string | null
  fileTree: any
  manualMatch: boolean | number | null
}

export class ShareRematchBatchService extends SequentialItemJob<RematchJobState> {
  protected readonly logTag = '[ShareRematchBatch]'
  /** 复用 enrich topic：事件按 jobId 隔离，消息盒子 type 独立，零契约变更 */
  protected readonly eventKey = createShareTmdbEnrichEventKey
  /** 逐条间隔：LLM + TMDB 外部请求，300ms 防配额挤占 */
  protected readonly intervalMs = 300

  private shareRepo = new ShareRepository()

  protected initState(total: number): Omit<RematchJobState, 'jobId' | 'status'> {
    return { total, done: 0, matched: 0, skipped: 0, notFound: 0, failed: 0 }
  }

  protected finishedPayload(state: RematchJobState): Record<string, unknown> {
    return {
      jobId: state.jobId,
      total: state.total,
      matched: state.matched,
      skipped: state.skipped,
      notFound: state.notFound,
      failed: state.failed,
      ...(state.errorMessage ? { error: state.errorMessage } : {})
    }
  }

  protected finishedMessage(state: RematchJobState): { level: MessageLevel; title: string; content: string } {
    const hasError = state.failed > 0 || Boolean(state.errorMessage)
    return {
      level: (hasError ? 'warning' : 'success') as MessageLevel,
      title: hasError ? '「TMDB 批量重匹配」部分条目未完成' : '「TMDB 批量重匹配」完成',
      content: `共 ${state.total} 条：重匹配 ${state.matched}，跳过锁定 ${state.skipped}，未找到 ${state.notFound}，失败 ${state.failed}`
    }
  }

  /**
   * 启动批量重匹配任务（同步返回 jobId，进度走 WS）。
   * @param forceRematch true = 覆盖 manualMatch 锁定；false = 跳过锁定资源（默认保护）
   */
  async startRematchJob(
    ids: string[],
    forceRematch: boolean,
    fieldMask: RebindFieldMask,
    userId?: string
  ): Promise<JobStart> {
    if (this.isRunning()) return this.onConflictRunning()
    const uniq = [...new Set(ids.filter(Boolean))]
    if (!uniq.length) return { jobId: '', total: 0, reused: false }

    const rows = (await this.shareRepo.findWhereIn(uniq)) as RematchRow[]
    if (!rows.length) return { jobId: '', total: 0, reused: false }

    const job = this.startLocked(
      rows.length,
      userId ? { userId, type: 'tmdb-rematch', label: 'TMDB 批量重匹配' } : undefined
    )
    this.guard(job, () => this.runRematchJob(job, rows, forceRematch, fieldMask, userId))
    return { jobId: job.jobId, total: job.total, reused: false }
  }

  private async runRematchJob(
    job: RematchJobState,
    rows: RematchRow[],
    forceRematch: boolean,
    fieldMask: RebindFieldMask,
    userId?: string
  ): Promise<void> {
    detailOnlyLogger.info(
      `[ShareRematchBatch] 任务启动 jobId=${job.jobId} 共 ${rows.length} 条 force=${forceRematch} operator=${userId ?? '-'}`
    )

    for (const row of rows) {
      let outcome: 'matched' | 'skipped' | 'notFound' | 'failed' = 'failed'
      let identifiedQuery: string | null = null

      try {
        const locked = row.manualMatch === true || row.manualMatch === 1
        if (!forceRematch && locked) {
          outcome = 'skipped'
          job.skipped++
        } else {
          // ① LLM 片名识别（失败内部已降级到清洗标题，不阻断）
          const tree = row.fileTree?.tree ?? null
          const identification = await identifyTitle({
            title: String(row.title ?? ''),
            platform: String(row.platform ?? ''),
            treeEvidenceText: buildTreeEvidenceText(tree, String(row.title ?? '')),
            treeKind: detectTreeContentKind(tree)
          })
          identifiedQuery = identification.query

          // ② TMDB 搜索取首条（enrichByTitle 内含相似度守卫 + 持久缓存，避免 popularity 顶上来的误匹配）
          const meta = await tmdbMetaService.enrichByTitle(identification.query)
          if (meta?.notFound || !Number(meta?.tmdbId)) {
            outcome = 'notFound'
            job.notFound++
          } else {
            // ③ 事务写回（P0 rebindWithMask：审计/边替换/缓存失效已内建）；
            //    force 时显式清 manualMatch，让误绑资源解锁并恢复自动富化
            await metaMatchService.rebindWithMask(
              [row.id],
              [{ source: 'tmdb', externalId: Number(meta.tmdbId), mediaType: meta.mediaType === 'tv' ? 'tv' : 'movie' }],
              fieldMask,
              {
                operatorId: userId,
                searchQuery: identifiedQuery,
                ...(forceRematch ? { clearManualMatch: true } : {})
              }
            )
            outcome = 'matched'
            job.matched++
          }
        }
      } catch (e: any) {
        detailOnlyLogger.warn(
          `[ShareRematchBatch] 单条失败 jobId=${job.jobId} id=${String(row.id).slice(0, 8)}: ${String(e?.message ?? e).slice(0, 120)}`
        )
        job.failed++
      }

      job.done++
      await this.publishProgress(job, {
        jobId: job.jobId,
        current: job.done,
        total: rows.length,
        id: row.id,
        title: row.title,
        outcome,
        query: identifiedQuery,
        summary: {
          matched: job.matched,
          skipped: job.skipped,
          notFound: job.notFound,
          failed: job.failed
        }
      })
      if (job.done < rows.length) await new Promise(r => setTimeout(r, this.intervalMs))
    }

    detailOnlyLogger.info(
      `[ShareRematchBatch] 任务完成 jobId=${job.jobId} 匹配=${job.matched} 跳过=${job.skipped} 未找到=${job.notFound} 失败=${job.failed}`
    )
    await this.publishFinished(job)
  }
}

export const shareRematchBatchService = new ShareRematchBatchService()
