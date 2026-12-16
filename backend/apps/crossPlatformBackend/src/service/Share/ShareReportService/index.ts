/**
 * ShareReport Service
 *
 * 网盘资源侵权投诉：C 端免登录提交（校验/防重/限流）+ 管理端列表与处理。
 * 查询细节收敛在 ShareReportRepository（backend-no-raw-sql：Service 不摸 SQL）。
 */

import { Op } from 'sequelize'
import { BusinessError } from '@behind/utils'
import { normalizePositiveInt as normalizePage } from '@behind/common'
import ShareReportRepository from '@/repository/ShareReportRepository'
import ShareRepository from '@/repository/ShareRepository'
import { REPORT_STATUS, REPORT_TYPE } from '@/config/shareEnums'

/** 重复投诉窗口：同资源同类型 24h 内视为重复，拒绝重复提交 */
const DUPLICATE_REPORT_WINDOW_MS = 24 * 3600 * 1000

/** 全局限流：每分钟最多 10 条新投诉（免登录接口防滥用；正常使用远低于此） */
const RATE_LIMIT_COUNT = 10
const RATE_LIMIT_WINDOW_MS = 60 * 1000

export interface SubmitReportInput {
  reportShareId: string
  reportType: string
  reason: string
  contact?: string | null
}

export class ShareReportService {
  /** 仓储以实例属性持有（测试可覆写注入 stub） */
  private shareReportRepository = new ShareReportRepository()
  private shareRepository = new ShareRepository()

  /** C 端提交投诉（免登录） */
  async submit(input: SubmitReportInput): Promise<{ id: string }> {
    const { reportShareId, reportType, reason, contact } = input

    // 1. 资源必须存在（软删除行也允许投诉——防止删除瞬间投诉 500，统一按存在性判断）
    const share = await this.shareRepository.findById(reportShareId)
    if (!share) throw new BusinessError('被投诉的资源不存在', 404)

    // 2. 重复投诉：同资源同类型 24h 内已有记录则拒绝
    const latestAt = await this.shareReportRepository.findLatestAt(reportShareId, reportType)
    if (latestAt && Date.now() - new Date(latestAt).getTime() < DUPLICATE_REPORT_WINDOW_MS) {
      throw new BusinessError('该资源近期已被投诉，我们会尽快核实处理，请勿重复提交', 429)
    }

    // 3. 全局限流：免登录接口按窗口计数，防脚本刷
    const since = new Date(Date.now() - RATE_LIMIT_WINDOW_MS)
    const recentCount = await this.shareReportRepository.countSince(since)
    if (recentCount >= RATE_LIMIT_COUNT) {
      throw new BusinessError('投诉过于频繁，请稍后再试', 429)
    }

    const row = await this.shareReportRepository.createReport({
      reportShareId,
      reportType,
      reason: reason.trim(),
      contact: contact?.trim() || null
    })
    return { id: row.id }
  }

  /** 管理端投诉列表（分页；status 不传全量，数字按处理状态筛选） */
  async list(params: {
    current: number
    size: number
    status?: number | string | null
    keyword?: string
  }) {
    const current = normalizePage(params.current, 1)
    const size = normalizePage(params.size, 20, 100)

    const where: Record<string | symbol, unknown> = {}
    // HTTP query 的值恒为字符串（'0'/'1'/'2'），不能直接用 typeof === 'number' 判断，
    // 否则管理端按状态筛选会被静默忽略。统一在这里做数字收敛 + 值域校验。
    const rawStatus = params.status
    if (rawStatus !== undefined && rawStatus !== null && rawStatus !== '') {
      const status = Number(rawStatus)
      if (!Number.isInteger(status) || !Object.values(REPORT_STATUS).includes(status as never)) {
        throw new BusinessError('投诉状态非法', 400)
      }
      where.status = status
    }
    if (params.keyword?.trim()) {
      const kw = params.keyword.trim()
      where[Op.or as symbol] = [
        { reason: { [Op.like]: `%${kw}%` } },
        { contact: { [Op.like]: `%${kw}%` } }
      ]
    }

    return this.shareReportRepository.paginate({ current, size }, { where: where as any, order: [['createdAt', 'DESC']] })
  }

  /** 管理端处理：标记已处理/已忽略（可附备注） */
  async handle(params: {
    id: string
    status: number
    handleNote?: string
  }): Promise<number> {
    if (!Object.values(REPORT_STATUS).includes(params.status as never)) {
      throw new BusinessError('处理状态非法', 400)
    }
    if (params.status === REPORT_STATUS.PENDING) {
      throw new BusinessError('不能改回待处理状态', 400)
    }
    const affected = await this.shareReportRepository.updateStatus(
      params.id,
      params.status,
      params.handleNote?.trim() || null
    )
    if (!affected) throw new BusinessError('投诉记录不存在或状态未变化', 404)
    return affected
  }

  /**
   * 管理端批量处理：标记已处理/已忽略（可附备注）。
   * 校验与单条 handle 同口径；批量场景同态/不存在的 id 不算错误（自然跳过），
   * 返回 { handled, skipped } 供前端提示实际生效条数。
   */
  async handleBatch(params: {
    ids: string[]
    status: number
    handleNote?: string
  }): Promise<{ handled: number; skipped: number }> {
    if (!params.ids.length) throw new BusinessError('未选择任何记录', 400)
    if (!Object.values(REPORT_STATUS).includes(params.status as never)) {
      throw new BusinessError('处理状态非法', 400)
    }
    if (params.status === REPORT_STATUS.PENDING) {
      throw new BusinessError('不能改回待处理状态', 400)
    }
    const handled = await this.shareReportRepository.updateStatusBatch(
      params.ids,
      params.status,
      params.handleNote?.trim() || null
    )
    return { handled, skipped: params.ids.length - handled }
  }

  /** 管理端计数总览（待处理角标用） */
  async summary(): Promise<{ pending: number; handled: number; ignored: number; total: number }> {
    const rows = await this.shareReportRepository.countByStatus()
    const by = (s: number) => rows.find((r) => Number(r.status) === s)?.c ?? 0
    return {
      pending: by(REPORT_STATUS.PENDING),
      handled: by(REPORT_STATUS.HANDLED),
      ignored: by(REPORT_STATUS.IGNORED),
      total: rows.reduce((acc, r) => acc + Number(r.c), 0)
    }
  }
}

export const shareReportService = new ShareReportService()

// 引用防未使用（REPORT_TYPE 当前仅 infringement 一类，校验在 Controller zod 层）
void REPORT_TYPE
