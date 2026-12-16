import { Op } from 'sequelize'
import { BaseRepository } from './BaseRepository'
import PanCrawlTask from '@/schema/panCrawl/PanCrawlTask'

/** TMDB 批量收录任务行的 remark 前缀（写侧 TmdbIngestService、读侧 findLatestTmdbBatch 共用，单一数据源） */
export const TMDB_TASK_REMARK_PREFIX = 'TMDB 批量收录'

export default class PanCrawlTaskRepository extends BaseRepository<PanCrawlTask> {
  constructor() {
    super(PanCrawlTask)
  }

  /** 只取任务 status（runTask 热循环的状态探针：外部终止检测，尽量轻） */
  async findStatusById(id: string): Promise<string | null> {
    const row = await this.model.findByPk(id, { attributes: ['status'] } as any)
    return row ? (row as any).status : null
  }

  /** 最近 N 天所有任务（auto + manual）的 keywords JSON 数组（冷却期过滤数据源）。
   *  冷却窗口锚点用应用侧时钟：历史注释称 Date 序列化偏 8h，系连接层未配 timezone 的旧问题，
   *  DB 时区方案 A（config/db.ts 连接层 '+00:00'）后读写对称，不再依赖 DB NOW() */
  async findRecentAutoKeywords(days: number): Promise<string[]> {
    const since = new Date(Date.now() - Math.max(0, Math.floor(days)) * 86400_000)
    const rows = (await this.model.findAll({
      where: {
        deletedAt: null,
        createdAt: { [Op.gte]: since }
      } as any,
      attributes: ['keywords'],
      raw: true
    } as any)) as Array<{ keywords: string | null }>
    const out: string[] = []
    for (const row of rows) {
      if (!row.keywords) continue
      try {
        const list = JSON.parse(row.keywords)
        if (Array.isArray(list)) for (const k of list) if (typeof k === 'string' && k.trim()) out.push(k.trim())
      } catch {
        // 跳过非法 JSON
      }
    }
    return out
  }

  /** 超时无进度的 pending/running 任务（僵尸清理查询；分钟阈值锚点同样用应用侧时钟） */
  async findStaleTasks(staleMinutes: number): Promise<PanCrawlTask[]> {
    const staleBefore = new Date(Date.now() - Math.max(0, Math.floor(staleMinutes)) * 60_000)
    return this.model.findAll({
      where: {
        status: { [Op.in]: ['pending', 'running'] },
        updatedAt: { [Op.lt]: staleBefore },
        deletedAt: null
      } as any,
      order: [['createdAt', 'ASC']]
    } as any)
  }

  /** 带乐观条件的失败标记（where 含预期 status，防并发下覆盖他人状态），返回是否生效 */
  async failStaleAtomically(
    id: string,
    expectedStatus: string,
    patch: { status: string; errorMessage: string; finishedAt: Date }
  ): Promise<boolean> {
    const [affected] = await this.model.update(patch, {
      where: { id, status: expectedStatus, deletedAt: null } as any
    } as any)
    return (affected || 0) > 0
  }

  /** 最近 N 条任务的状态与错误信息（告警连败判定用，新→旧；paranoid 自动滤软删） */
  async listRecentWithErrors(limit = 20): Promise<Array<{ status: string | null; errorMessage: string | null }>> {
    return this.model.findAll({
      attributes: ['status', 'errorMessage'],
      order: [['createdAt', 'DESC']],
      limit,
      raw: true
    } as any)
  }

  /**
   * 最新一条运行中的爬取任务行实时统计（panCrawl.job getLiveProgress 数据源）。
   * 原为 job 内 db.query 原生 SQL（AGENTS §17.19 违规），下沉 schema 查询，行为一致：
   * status=running 且排除 TMDB 批量收录行（remark 前缀过滤），取 createdAt 最新一条。
   */
  async findRunningProgress(): Promise<{ totalKeywords: number | null; processedKeywords: number | null; importedCount: number | null } | null> {
    const row = (await this.model.findOne({
      where: {
        status: 'running',
        [Op.or]: [{ remark: null }, { remark: { [Op.notLike]: `${TMDB_TASK_REMARK_PREFIX}%` } }]
      } as any,
      order: [['createdAt', 'DESC']],
      attributes: ['totalKeywords', 'processedKeywords', 'importedCount'],
      raw: true
    } as any)) as { totalKeywords: number | null; processedKeywords: number | null; importedCount: number | null } | null
    return row ?? null
  }

  /**
   * 最近一条 TMDB 批量收录任务行（TmdbIngestService.findLatestTaskRow 数据源）。
   * 原为 db.query 原生 SQL，下沉 schema 查询。running=true 限定运行中，否则不限状态取最新。
   */
  async findLatestTmdbBatch(
    running: boolean
  ): Promise<Pick<PanCrawlTask, 'id' | 'remark' | 'status' | 'totalKeywords' | 'processedKeywords' | 'importedCount' | 'duplicateCount'> | null> {
    const row = await this.model.findOne({
      where: {
        remark: { [Op.like]: `${TMDB_TASK_REMARK_PREFIX}%` },
        ...(running ? { status: 'running' } : {})
      } as any,
      order: [['createdAt', 'DESC']],
      attributes: ['id', 'remark', 'status', 'totalKeywords', 'processedKeywords', 'importedCount', 'duplicateCount']
    } as any)
    return (row as any) ?? null
  }
}
