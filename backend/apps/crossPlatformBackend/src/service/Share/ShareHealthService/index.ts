/**
 * 资源健康度日报 Service（R11）
 *
 * 口径冻结：.docs/09-10/攒点工具需求开发文档.md §3.1（蓝本 .temp/share-meta-backfill/stat-meta-gaps.mts）。
 * 数据访问全部走 ShareRepository.collectHealthStats（聚合 fn/literal 收敛在仓储层，Service 只做指标组装）；
 * statDate 由应用层按 Asia/Shanghai 日界计算——不可依赖 DB NOW()（MEMORY: server-db-timezone-utc8）。
 */
import { Op } from 'sequelize'
import ShareHealthSnapshotRepository from '@/repository/ShareHealthSnapshotRepository'
import ShareRepository from '@/repository/ShareRepository'
import { info as logInfo } from '@/config/log4j'

export interface HealthMetrics {
  total: number
  bySourceType: { crawl: number; manual: number; import: number }
  byPlatform: Array<{ platform: string; total: number; valid: number; hasTree: number; hasMeta: number }>
  linkStatus: { unchecked: number; valid: number; invalid: number; error: number }
  rates: { invalidRate: number; extractRate: number; treeRate: number; tmdbRate: number }
  gaps: { tmdbMissing: number; notFoundStale: number; liveNoTree: number; quarkNoFid: number }
}

const pct = (num: number, den: number): number => (den === 0 ? 0 : Math.round((num / den) * 1000) / 10)

export default class ShareHealthService {
  private snapshotRepo = new ShareHealthSnapshotRepository()
  private shareRepo = new ShareRepository()

  /** 采集当日全量指标（只读，幂等） */
  async collectMetrics(): Promise<HealthMetrics> {
    const stats = await this.shareRepo.collectHealthStats()
    const { byPlatformRows, statusRows, sourceRows, extractCount, tmdbMissing, notFoundStale, liveNoTree } = stats
    const quarkNoFid = await this.shareRepo.countNoFidRows('QUARK')

    const total = byPlatformRows.reduce((s, r) => s + r.total, 0)
    const valid = byPlatformRows.reduce((s, r) => s + r.valid, 0)
    const hasTree = byPlatformRows.reduce((s, r) => s + r.hasTree, 0)
    const hasMeta = byPlatformRows.reduce((s, r) => s + r.hasMeta, 0)

    const statusMap = new Map(statusRows.map(r => [r.linkStatus, r.c]))

    const invalid = statusMap.get(2) || 0

    return {
      total,
      bySourceType: {
        crawl: sourceRows.find(r => r.sourceType === 'crawl')?.c || 0,
        manual: sourceRows.find(r => r.sourceType === 'manual')?.c || 0,
        // 0923 excel 收录：import 来源计入健康统计
        import: sourceRows.find(r => r.sourceType === 'import')?.c || 0
      },
      byPlatform: byPlatformRows.map(r => ({
        platform: r.platform,
        total: r.total,
        valid: r.valid,
        hasTree: r.hasTree,
        hasMeta: r.hasMeta
      })),
      linkStatus: {
        unchecked: statusMap.get(0) || 0,
        valid,
        invalid,
        error: statusMap.get(3) || 0
      },
      rates: {
        invalidRate: pct(invalid, total),
        extractRate: pct(extractCount, total),
        treeRate: pct(hasTree, total),
        tmdbRate: pct(hasMeta, total)
      },
      gaps: {
        tmdbMissing,
        notFoundStale,
        liveNoTree,
        quarkNoFid
      }
    }
  }

  /** 采集并 upsert 当天快照（幂等：同日重跑刷新） */
  async takeSnapshot(): Promise<{ statDate: string; metrics: HealthMetrics; reused: boolean }> {
    const statDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date())
    const metrics = await this.collectMetrics()
    const existing = await this.snapshotRepo.upsertByDate(statDate, metrics)
    logInfo(`[ShareHealthService] 健康度快照已落库 ${statDate}: total=${metrics.total} invalidRate=${metrics.rates.invalidRate}%`)
    return { statDate, metrics, reused: !!(existing as any).createdAt }
  }

  /** 管理端趋势分页（可按统计日期范围筛选） */
  async listSnapshots(
    current: number,
    size: number,
    filter: { statDateFrom?: string; statDateTo?: string } = {}
  ) {
    const where: Record<string, any> = {}
    if (filter.statDateFrom || filter.statDateTo) {
      const cond: Record<symbol, string> = {}
      if (filter.statDateFrom) cond[Op.gte] = filter.statDateFrom
      if (filter.statDateTo) cond[Op.lte] = filter.statDateTo
      where.statDate = cond
    }
    return this.snapshotRepo.paginateDesc(current, size, where)
  }

  /**
   * 异常资源分页（缺口下钻清单，实时口径与快照指标一致）
   * abnormalType: invalid / error / unchecked / liveNoTree / tmdbMissing / notFoundStale / noFid
   */
  async listAbnormal(
    abnormalType: string,
    current: number,
    size: number,
    extra: { platform?: string; keyword?: string } = {}
  ) {
    const { rows, count } = await this.shareRepo.findAbnormalPage(abnormalType, { current, size }, extra)
    return {
      records: (rows as any[]).map(r => {
        const plain = r.get({ plain: true }) as any
        return {
          id: plain.id,
          title: plain.title,
          platform: plain.platform,
          url: plain.url,
          linkStatus: plain.linkStatus,
          linkCheckReason: plain.linkCheckReason,
          extractCode: plain.extractCode,
          sourceType: plain.sourceType,
          tmdbTitle: plain.tmdbMeta?.title ?? null,
          tmdbNotFound: plain.tmdbMeta?.notFound ?? false,
          // 手动匹配标记以列为准（tmdbMeta.manualMatched 已停写，2026-09-17 统一）
          manualMatched: !!plain.manualMatch,
          updatedAt: plain.updatedAt
        }
      }),
      total: count,
      current,
      size
    }
  }

  /** 最新一条（无则现场采集一份不落库，管理端首访也有数据） */
  async latest(): Promise<{ statDate: string; metrics: HealthMetrics; persisted: boolean }> {
    const row = await this.snapshotRepo.findLatest()
    if (row) {
      const metrics = (row as any).metrics as HealthMetrics
      // 新增指标的历史快照兼容：quarkNoFid（2026-10-06 加）在旧快照 JSON 里缺键，展示时补实时统计
      //（只改响应对象不落库，趋势口径保持历史原样）
      if (metrics?.gaps && metrics.gaps.quarkNoFid == null) {
        metrics.gaps.quarkNoFid = await this.shareRepo.countNoFidRows('QUARK')
      }
      return { statDate: (row as any).statDate, metrics, persisted: true }
    }
    const metrics = await this.collectMetrics()
    const statDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date())
    return { statDate, metrics, persisted: false }
  }
}

export const shareHealthService = new ShareHealthService()
