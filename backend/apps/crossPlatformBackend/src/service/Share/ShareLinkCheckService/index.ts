/**
 * Share 链接健康检测 Service
 *
 * 管理端手动触发（无定时复检），对网盘分享链接逐条探测，
 * 写回 linkStatus / linkCheckedAt / linkCheckReason（不触碰运营状态 status）。
 * 单条间隔 800ms 防风控，逐条写回互不阻塞。
 * 每条检测结果输出 info 级结构化日志（经 dbAppender 批量写入 app_log 表），
 * 携带 httpStatus / finalUrl / 分享标题 / htmlLength 等误判排查证据。
 *
 * 2026-09-05 起改为异步任务模型：startJob 立即返回 jobId，检测在后台执行，
 * 逐条进度经 WS 实时推送（share:link-check:{jobId}:progress / :finished），
 * 全局同时只允许一个检测任务，重复触发复用同一 jobId。
 */

import { Op } from 'sequelize'
import ShareRepository from '@/repository/ShareRepository'
import Share from '@/schema/share/Share'
import { BusinessError } from '@behind/utils'
import { LINK_STATUS } from '@/config/shareEnums'
import { verifyPanLink } from '../LinkCheck/panLinkChecker'
import { buildFileTreeColumn } from '../LinkCheck/fileTreeColumn'
import { info as logInfo, error as logError } from '@/config/log4j'
import { createShareLinkCheckEventKey } from '@/realtime/eventKey'
import { SequentialItemJob, type JobState } from '../shared/SequentialItemJob'

export interface TriggerLinkCheckInput {
  /** 精确指定资源 ID（优先于 scope） */
  ids?: string[]
  /** pending=未检测+检测异常重试（默认）；all=全量复检 */
  scope?: 'pending' | 'all'
  /** 单次检测上限，默认 20，硬上限 50（同步接口防超时） */
  limit?: number
  /** 触发人（0925 消息盒子：开始/结束回执投递目标） */
  userId?: string
}

export interface LinkCheckItemResult {
  id: string
  title: string
  platform: string
  url: string
  linkStatus: number
  reason: string
  /** 检测时抓到的分享标题（实际内容证据） */
  shareTitle: string | null
  elapsedMs: number
}

export interface LinkCheckSummary {
  total: number
  valid: number
  invalid: number
  error: number
  items: LinkCheckItemResult[]
}

/** startJob 同步返回给前端的任务凭据（进度走 WS） */
export interface LinkCheckJobStart {
  /** 空 jobId = 没有待检测条目，不会启动任务 */
  jobId: string
  total: number
  /** true = 已有任务在跑，复用了该 jobId */
  reused: boolean
}

/** share:link-check:{jobId}:progress 事件负载 */
export interface LinkCheckProgressPayload {
  jobId: string
  current: number
  total: number
  item: LinkCheckItemResult
  summary: { valid: number; invalid: number; error: number }
}

/** 任务内部状态 */
interface LinkCheckJobState extends JobState {
  valid: number
  invalid: number
  error: number
  items: LinkCheckItemResult[]
}

/** 单任务条目上限（2026-09-30 用户需求：配合列表页 100/页，批量勾选检测放开到 100） */
const HARD_LIMIT = 100
const REQUEST_INTERVAL_MS = 800

/** linkStatus 数值 → 日志可读标签 */
const LINK_STATUS_LABEL: Record<number, string> = {
  [LINK_STATUS.UNCHECKED]: '未检测',
  [LINK_STATUS.VALID]: '有效',
  [LINK_STATUS.INVALID]: '失效',
  [LINK_STATUS.ERROR]: '检测异常'
}

export default class ShareLinkCheckService extends SequentialItemJob<LinkCheckJobState> {
  private shareRepo = new ShareRepository()

  protected readonly logTag = '[ShareLinkCheck]'
  protected readonly eventKey = createShareLinkCheckEventKey
  protected readonly intervalMs = REQUEST_INTERVAL_MS

  protected initState(total: number): Omit<LinkCheckJobState, 'jobId' | 'status'> {
    return { total, done: 0, valid: 0, invalid: 0, error: 0, items: [] }
  }

  protected finishedPayload(state: LinkCheckJobState): Record<string, unknown> {
    return { total: state.items.length, valid: state.valid, invalid: state.invalid, error: state.error, items: state.items }
  }

  /** 消息盒子弹要（0925）：全部有效=success，有失效/异常=warning，异常中断=error */
  protected finishedMessage(state: LinkCheckJobState) {
    const total = state.items.length
    const summary = `共 ${total} 条：有效 ${state.valid} / 失效 ${state.invalid} / 异常 ${state.error}`
    if (state.errorMessage) {
      return { level: 'error' as const, title: '链接检测任务异常中断', content: `${summary}；中断原因：${state.errorMessage}` }
    }
    const level = state.error > 0 || state.invalid > 0 ? ('warning' as const) : ('success' as const)
    return { level, title: `链接检测完成（${total} 条）`, content: summary }
  }

  /**
   * 启动异步检测任务：立即返回 jobId，不阻塞 HTTP 请求。
   * 逐条进度经 WS 推送 share:link-check:{jobId}:progress，
   * 结束推送 share:link-check:{jobId}:finished（负载为完整 LinkCheckSummary）。
   */
  async startJob(input: TriggerLinkCheckInput): Promise<LinkCheckJobStart> {
    if (this.isRunning()) return this.onConflictRunning() as LinkCheckJobStart

    const limit = Math.min(Math.max(1, Number(input.limit) || 20), HARD_LIMIT)
    const rows = await this.listTargets(input, limit)
    // 空任务不启动：瞬时结束的 finished 事件会在前端订阅前发布（事件总线无重放），前端会收不到
    if (rows.length === 0) {
      return { jobId: '', total: 0, reused: false }
    }
    const job = this.startLocked(
      rows.length,
      input.userId ? { userId: input.userId, type: 'link-check', label: '链接检测' } : undefined
    )

    logInfo(`${this.logTag} 任务启动 jobId=${job.jobId} 共 ${rows.length} 条（scope=${input.ids ? 'ids' : input.scope || 'pending'}）`)
    this.guard(job, () => this.runJob(job, rows))

    return { jobId: job.jobId, total: job.total, reused: false }
  }

  /** 逐条串行检测 + 写回 + 推送进度（防风控：条目间隔 REQUEST_INTERVAL_MS） */
  private async runJob(job: LinkCheckJobState, rows: Array<{ id: string; title: string; platform: string; url: string; extractCode: string | null }>) {
    for (const [index, row] of rows.entries()) {
      const item = await this.probeAndWriteback(row)
      job.items.push(item)
      job.done = index + 1
      if (item.linkStatus === LINK_STATUS.VALID) job.valid++
      else if (item.linkStatus === LINK_STATUS.INVALID) job.invalid++
      else if (item.linkStatus === LINK_STATUS.ERROR) job.error++

      logInfo(
        `[ShareLinkCheck] [${job.done}/${job.total}] id=${row.id} platform=${row.platform} ${row.url} => ` +
        `${LINK_STATUS_LABEL[item.linkStatus] ?? item.linkStatus}（分享标题=${item.shareTitle ?? '-'} ` +
        `耗时=${item.elapsedMs}ms）判定依据：${item.reason}`
      )
      await this.publishProgress(job, {
        jobId: job.jobId,
        current: job.done,
        total: job.total,
        item,
        summary: { valid: job.valid, invalid: job.invalid, error: job.error }
      })

      if (index < rows.length - 1) await this.sleep()
    }

    await this.publishFinished(
      job,
      `检测完成: 有效 ${job.valid} / 失效 ${job.invalid} / 异常 ${job.error}，共 ${job.items.length}`
    )
  }

  /**
   * 单条探测并回写（2026-10-20 工作流原子化抽出的公共方法，runJob 逐条复用）：
   * 夸克等平台传提取码探测真实内容（2026-09-03：修"需提取码"分享被误杀 INVALID）；
   * fetchTree=true 顺带刷新 fileTree 列（低频管理操作，量 20-50 可承受）。
   * 写回失败不阻断（返回 item 但 logError——巡检的写回是旁路增强，探测结论本身已在返回值中）。
   */
  async probeAndWriteback(row: { id: string; title: string; platform: string; url: string; extractCode: string | null }): Promise<LinkCheckItemResult> {
    const result = await verifyPanLink(row.url, { extractCode: row.extractCode, fetchTree: true })
    const payload: Record<string, any> = {
      linkStatus: result.linkStatus,
      linkCheckedAt: new Date(),
      linkCheckReason: result.reason.slice(0, 255)
    }
    // 探测到文件树 → 原子刷新 fileTree 列（公共构造，与「更新文件树」操作同一落库格式；探测不到保留原值）
    const fileTree = buildFileTreeColumn(result)
    if (fileTree) {
      payload.fileTree = fileTree
    }
    try {
      await this.shareRepo.update(row.id, payload as any)
    } catch (err: any) {
      logError(`[ShareLinkCheck] 写回失败 id=${row.id}: ${err?.message}`)
    }
    return {
      id: row.id,
      title: row.title,
      platform: row.platform,
      url: row.url,
      linkStatus: result.linkStatus,
      reason: result.reason,
      shareTitle: result.title,
      elapsedMs: result.elapsedMs
    }
  }

  /**
   * 检测目标清单（2026-10-20 工作流原子化公开化，startJob 复用）：
   * ids 优先；pending = 未检测(0)+检测异常(3)；all = 全部未软删的网盘分享
   */
  async listTargets(input: TriggerLinkCheckInput, limit: number): Promise<Array<{ id: string; title: string; platform: string; url: string; extractCode: string | null }>> {
    const where: any = { deletedAt: null }

    if (input.ids?.length) {
      where.id = { [Op.in]: [...new Set(input.ids)] }
    } else if (input.scope === 'all') {
      // 全量复检，不加条件
    } else {
      where.linkStatus = { [Op.in]: [LINK_STATUS.UNCHECKED, LINK_STATUS.ERROR] }
    }

    const rows = await Share.findAll({
      attributes: ['id', 'title', 'platform', 'url', 'extractCode'],
      where,
      order: [['linkStatus', 'ASC'], ['createdAt', 'DESC']],
      limit
    })
    if (input.ids?.length && rows.length === 0) {
      throw new BusinessError('指定的资源不存在', 404)
    }
    return rows.map((r: any) => ({ id: r.id, title: r.title, platform: r.platform, url: r.url, extractCode: r.extractCode }))
  }
}

export const shareLinkCheckService = new ShareLinkCheckService()
