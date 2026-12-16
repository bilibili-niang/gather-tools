/**
 * ShareReport Repository
 *
 * 投诉提交 / 后台列表 / 处理状态流转的持久化层。
 * 业务规则（资源存在性校验 / 重复投诉判定 / 限流口径）留 ShareReportService。
 */

import { Op } from 'sequelize'
import { BaseRepository } from './BaseRepository'
import ShareReport from '@/schema/share/ShareReport'
import { } from '@/config/shareEnums'

export default class ShareReportRepository extends BaseRepository<ShareReport> {
  constructor() {
    super(ShareReport)
  }

  /** 提交投诉（免登录 C 端写入） */
  async createReport(data: {
    reportShareId: string
    reportType: string
    reason: string
    contact: string | null
  }): Promise<ShareReport> {
    return this.model.create(data as any)
  }

  /** 最近一次同资源同类型的投诉时间（重复投诉判定用） */
  async findLatestAt(reportShareId: string, reportType: string): Promise<Date | null> {
    const row = await this.model.findOne({
      where: { reportShareId, reportType } as any,
      order: [['createdAt', 'DESC']]
    } as any)
    return row?.createdAt ?? null
  }

  /** 指定时间窗内某来源的投诉总数（限流计数用；reporterKey 预留：当前免登录按全局计数） */
  async countSince(since: Date): Promise<number> {
    return (await this.model.count({ where: { createdAt: { [Op.gte]: since } } } as any)) as unknown as number
  }

  /** 后台列表按处理状态筛选（PENDING 优先排序由调用方给定；all = 全量） */
  async findAdminRows(status: number | 'all', order: any[] = [['createdAt', 'DESC']]) {
    const where = status === 'all' ? {} : { status } as any
    return this.model.findAll({ where, order } as any)
  }

  /** 处理状态流转（已处理 / 已忽略），可附备注 */
  async updateStatus(
    id: string,
    status: number,
    handleNote: string | null
  ): Promise<number> {
    const [affected] = await this.model.update(
      { status, handleNote } as any,
      { where: { id, status: { [Op.ne]: status } } as any }
    )
    return affected || 0
  }

  /** 管理端批量处理（同态/不存在自然跳过：status<>目标 才更新），返回实际处理行数 */
  async updateStatusBatch(
    ids: string[],
    status: number,
    handleNote: string | null
  ): Promise<number> {
    const [affected] = await this.model.update(
      { status, handleNote } as any,
      { where: { id: { [Op.in]: ids }, status: { [Op.ne]: status } } as any }
    )
    return affected || 0
  }

  /** 后台计数总览（按处理状态分组） */
  async countByStatus(): Promise<Array<{ status: number; c: number }>> {
    return this.model.findAll({
      attributes: ['status', [this.model.sequelize!.fn('COUNT', this.model.sequelize!.col('id')), 'c']],
      group: ['status'],
      raw: true
    }) as unknown as Array<{ status: number; c: number }>
  }
}
