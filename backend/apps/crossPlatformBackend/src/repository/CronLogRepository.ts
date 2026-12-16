import { BaseRepository } from './BaseRepository'
import { Op, Sequelize } from 'sequelize'
import CronLog from '@/schema/cron/CronLog'

/**
 * panCrawl 结果 JSON 聚合 attributes 工厂（每日聚合与总量两处共用，每次新建防共享实例被 Sequelize 改写）。
 * SUM(CASE/JSON_EXTRACT) 为 ORM 无抽象的聚合场景，fn/literal 收敛在仓储层（合规逃生舱）
 */
const buildJsonSumAttrs = () => [
  [Sequelize.fn('SUM', Sequelize.literal("COALESCE(JSON_EXTRACT(result, '$.panLinkCount'), 0)")), 'links'],
  [Sequelize.fn('SUM', Sequelize.literal("COALESCE(JSON_EXTRACT(result, '$.extractedCount'), JSON_EXTRACT(result, '$.panLinkCount'), 0)")), 'extracted'],
  [Sequelize.fn('SUM', Sequelize.literal("COALESCE(JSON_EXTRACT(result, '$.importedCount'), 0)")), 'imported'],
  [Sequelize.fn('SUM', Sequelize.literal("COALESCE(JSON_EXTRACT(result, '$.duplicateCount'), 0)")), 'duplicate']
]

/**
 * 定时任务执行日志 Repository
 *
 * 在 BaseRepository 之上补充：统计聚合、过期清理
 */
export default class CronLogRepository extends BaseRepository<CronLog> {
  constructor() {
    super(CronLog)
  }

  /** 按任务聚合执行统计 */
  async getStats(jobId: string, startDate?: string, endDate?: string) {
    const where: any = { jobId }
    if (startDate || endDate) {
      where.createdAt = {}
      if (startDate) where.createdAt[Op.gte] = new Date(`${startDate}T00:00:00`)
      if (endDate) where.createdAt[Op.lte] = new Date(`${endDate}T23:59:59`)
    }

    const totalRuns = await this.model.count({ where })
    const successRuns = await this.model.count({ where: { ...where, status: 'success' } as any })
    const failRuns = await this.model.count({ where: { ...where, status: 'failed' } as any } as any)
    const avgDurationRow = await this.model.findOne({
      where: { ...where, status: 'success' } as any,
      attributes: [[Sequelize.fn('AVG', Sequelize.col('duration')), 'avgDuration']],
      raw: true
    } as any)
    const avgDuration = avgDurationRow ? Math.round(Number((avgDurationRow as any).avgDuration) || 0) : 0

    // 按天聚合（成功/失败次数 + panCrawl 链接数）
    const dailyRows = await this.model.findAll({
      where,
      attributes: [
        [Sequelize.fn('DATE_FORMAT', Sequelize.col('createdAt'), '%Y-%m-%d'), 'date'],
        [Sequelize.fn('COUNT', Sequelize.col('id')), 'runs'],
        [Sequelize.fn('SUM', Sequelize.literal("CASE WHEN status = 'success' THEN 1 ELSE 0 END")), 'success'],
        [Sequelize.fn('SUM', Sequelize.literal("CASE WHEN status = 'failed' THEN 1 ELSE 0 END")), 'fail'],
        ...buildJsonSumAttrs()
      ],
      group: [Sequelize.fn('DATE_FORMAT', Sequelize.col('createdAt'), '%Y-%m-%d')],
      order: [[Sequelize.fn('DATE_FORMAT', Sequelize.col('createdAt'), '%Y-%m-%d'), 'DESC']],
      raw: true
    } as any)

    // 总链接数（panCrawl 任务的结果里带 panLinkCount）
    const totalLinksRow = await this.model.findOne({
      where,
      attributes: buildJsonSumAttrs(),
      raw: true
    } as any)

    return {
      totalRuns,
      successRuns,
      failRuns,
      avgDuration,
      totalLinks: Math.round(Number((totalLinksRow as any)?.links) || 0),
      totalExtracted: Math.round(Number((totalLinksRow as any)?.extracted) || 0),
      totalImported: Math.round(Number((totalLinksRow as any)?.imported) || 0),
      totalDuplicate: Math.round(Number((totalLinksRow as any)?.duplicate) || 0),
      dailyRows: (dailyRows as any[]).map(row => ({
        date: String(row.date),
        runs: Number(row.runs) || 0,
        success: Number(row.success) || 0,
        fail: Number(row.fail) || 0,
        links: Math.round(Number(row.links) || 0),
        extracted: Math.round(Number(row.extracted) || 0),
        imported: Math.round(Number(row.imported) || 0),
        duplicate: Math.round(Number(row.duplicate) || 0)
      }))
    }
  }

  /** 删除指定日期之前的日志（数据清理任务用） */
  async deleteBefore(date: Date) {
    return this.model.destroy({ where: { createdAt: { [Op.lt]: date } } as any })
  }

  /** 某任务最近 N 条 scheduled 执行状态（告警连败判定用，新→旧） */
  async listRecentScheduledStatuses(jobId: string, limit = 20): Promise<string[]> {
    const rows = (await this.model.findAll({
      where: { jobId, triggerType: 'scheduled' } as any,
      order: [['startedAt', 'DESC']],
      limit,
      attributes: ['status'],
      raw: true
    } as any)) as Array<{ status: string | null }>
    return rows.map(r => String(r.status))
  }

  /**
   * 某任务最近一条 running 中的执行记录（BaseJob.getLiveProgress 进度兜底数据源）。
   * 原为 base.job 内 db.query 原生 SQL（AGENTS §17.19 违规），下沉 schema 查询，行为一致：
   * jobId 过滤 + status=running，按 createdAt 取最新一条，返回 startedAt/createdAt。
   */
  async findLatestRunning(jobId: string): Promise<{ startedAt: Date | null; createdAt: Date | null } | null> {
    const row = (await this.model.findOne({
      where: { jobId, status: 'running' } as any,
      order: [['createdAt', 'DESC']],
      attributes: ['startedAt', 'createdAt'],
      raw: true
    } as any)) as { startedAt: Date | null; createdAt: Date | null } | null
    return row ?? null
  }
}
