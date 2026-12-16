/**
 * 定时任务日志 Service（日志查询 + 统计聚合）
 *
 * 来源：.docs/08-26/定时任务系统需求实现文档.md §5.2 / §5.3
 */
import CronLogRepository from '@/repository/CronLogRepository'
import { BusinessError } from '@behind/utils'

export interface ListCronLogQuery {
  jobId?: string
  current?: number
  size?: number
  status?: string
}

export interface CronLogStatsQuery {
  startDate?: string
  endDate?: string
}

export default class CronLogService {
  private logRepo = new CronLogRepository()

  async list(query: ListCronLogQuery) {
    const where: any = {}
    if (query.jobId) where.jobId = query.jobId
    if (query.status) where.status = query.status
    return this.logRepo.paginate(
      { current: query.current || 1, size: query.size || 20 },
      { where, order: [['createdAt', 'DESC']] }
    )
  }

  async getById(id: string) {
    const log = await this.logRepo.findById(id)
    if (!log) throw new BusinessError('执行日志不存在', 404)
    return log
  }

  async getStats(jobId: string, query: CronLogStatsQuery = {}) {
    const raw = await this.logRepo.getStats(jobId, query.startDate, query.endDate)
    const successRate = raw.totalRuns > 0 ? Math.round((raw.successRuns / raw.totalRuns) * 10000) / 100 : 0
    return {
      totalRuns: raw.totalRuns,
      successRuns: raw.successRuns,
      failRuns: raw.failRuns,
      successRate,
      avgDuration: raw.avgDuration,
      totalLinks: raw.totalLinks,
      dailyStats: raw.dailyRows
    }
  }
}
