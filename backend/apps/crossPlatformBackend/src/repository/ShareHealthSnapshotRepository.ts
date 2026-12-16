import { BaseRepository } from './BaseRepository'
import ShareHealthSnapshot from '@/schema/share/ShareHealthSnapshot'
import { Op } from 'sequelize'

/**
 * 资源健康度快照 Repository（R11）
 *
 * 一天一行：upsertByDate 按 statDate 判重（重复执行只刷新当天快照，幂等）
 */
export default class ShareHealthSnapshotRepository extends BaseRepository<ShareHealthSnapshot> {
  constructor() {
    super(ShareHealthSnapshot)
  }

  /** 按统计日期 upsert（同日重跑刷新 metrics，不产生第二行） */
  async upsertByDate(statDate: string, metrics: any): Promise<ShareHealthSnapshot> {
    const existing = await this.model.findOne({ where: { statDate } as any })
    if (existing) {
      await this.model.update({ metrics }, { where: { statDate } as any })
      return this.model.findOne({ where: { statDate } as any }) as unknown as Promise<ShareHealthSnapshot>
    }
    return this.model.create({ statDate, metrics } as any) as unknown as Promise<ShareHealthSnapshot>
  }

  /** 分页拉趋势（新 → 旧；可按统计日期范围筛选） */
  async paginateDesc(current: number, size: number, where: Record<string, any> = {}) {
    return this.paginate(
      { current, size },
      { where: where as any, order: [['statDate', 'DESC']] }
    )
  }

  /** 最新一条快照（无数据返回 null，管理端据此提示"尚未生成"） */
  async findLatest(): Promise<ShareHealthSnapshot | null> {
    return this.model.findOne({ order: [['statDate', 'DESC']] }) as unknown as Promise<ShareHealthSnapshot | null>
  }

  /** 近 N 天快照（趋势图数据源，旧 → 新） */
  async findRecentDays(days: number): Promise<ShareHealthSnapshot[]> {
    return this.model.findAll({
      where: { statDate: { [Op.gte]: new Date(Date.now() - days * 86400000) } } as any,
      order: [['statDate', 'ASC']]
    }) as unknown as Promise<ShareHealthSnapshot[]>
  }
}
