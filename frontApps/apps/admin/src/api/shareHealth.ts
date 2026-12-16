/**
 * 资源健康度日报 API（R11）
 *
 * 管理端两个只读接口，契约对齐 ShareHealthController：
 *   GET /api/admin/share-health/latest    最新快照（无快照时现场采集，persisted=false）
 *   GET /api/admin/share-health/snapshots 趋势分页（records/total/current/size/pages）
 * 来源：.docs/09-10/攒点工具需求开发文档.md §3.2
 */
import { bridgeT, reqResolve } from '@pkg/utils'
import type { ResponseChain } from '@pkg/utils'
import request from '@/api/request'
import type { RequestPagination, PaginationData } from '@/api/request'

// ============ 类型定义 ============

/** 与后端 ShareHealthService.HealthMetrics 同构（口径冻结见开发文档 §3.1） */
export interface HealthMetrics {
  total: number
  bySourceType: { crawl: number; manual: number }
  byPlatform: Array<{ platform: string; total: number; valid: number; hasTree: number; hasMeta: number }>
  linkStatus: { unchecked: number; valid: number; invalid: number; error: number }
  rates: {
    /** 失效率 */
    invalidRate: number
    /** 有码率 */
    extractRate: number
    /** 建树率 */
    treeRate: number
    /** TMDB 覆盖率 */
    tmdbRate: number
  }
  gaps: {
    /** TMDB 缺失（非手动匹配） */
    tmdbMissing: number
    /** notFound 超期（>7 天） */
    notFoundStale: number
    /** 活链无文件树 */
    liveNoTree: number
    /** 夸克有树但未取 fid（在线播放定位用，2026-10-06） */
    quarkNoFid: number
  }
}

export interface ShareHealthSnapshot {
  id: string
  statDate: string
  metrics: HealthMetrics
  createdAt: string
}

export interface LatestSnapshot {
  statDate: string
  metrics: HealthMetrics
  /** false = 尚无落库快照，当前为实时采集值 */
  persisted: boolean
}

export interface SnapshotListParams extends Partial<RequestPagination> {}

// ============ 健康度 API ============

export const getLatestShareHealth = (): Promise<ResponseChain<LatestSnapshot> | null> =>
  reqResolve(request.get('/api/admin/share-health/latest')).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.shareHealth.latestFail', '获取最新健康度快照失败')
  })

export const listShareHealthSnapshots = (
  params: SnapshotListParams
): Promise<ResponseChain<PaginationData<ShareHealthSnapshot>> | null> =>
  reqResolve(request.get('/api/admin/share-health/snapshots', { params })).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.shareHealth.snapshotsFail', '获取健康度快照列表失败')
  })

// ============ 异常资源下钻（2026-09-12，实时口径与快照指标一致） ============

/** 异常类型（与后端 ShareRepository.findAbnormalPage 口径一致） */
export type AbnormalType =
  | 'invalid'
  | 'error'
  | 'unchecked'
  | 'liveNoTree'
  | 'tmdbMissing'
  | 'notFoundStale'
  | 'noFid'

/** 异常资源行 */
export interface AbnormalResourceItem {
  id: string
  title: string
  platform: string
  url: string
  linkStatus: number
  /** 最近一次检测判定依据（失效排查用） */
  linkCheckReason: string | null
  extractCode: string | null
  sourceType: 'manual' | 'crawl'
  tmdbTitle: string | null
  tmdbNotFound: boolean
  manualMatched: boolean
  updatedAt: string
}

export interface AbnormalResourceParams extends Partial<RequestPagination> {
  abnormalType: AbnormalType
  platform?: string
  keyword?: string
}

/** 异常资源分页（健康度缺口下钻清单） */
export const getAbnormalShareResources = (
  params: AbnormalResourceParams
): Promise<ResponseChain<PaginationData<AbnormalResourceItem>> | null> =>
  reqResolve(request.get('/api/admin/share-health/abnormal-resources', { params })).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.shareHealth.abnormalFail', '获取异常资源列表失败')
  })
