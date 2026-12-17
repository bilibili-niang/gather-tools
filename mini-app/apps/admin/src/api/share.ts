/**
 * 资源分享公开 API（2026-10-14 小程序端，与 frontApps admin C 端同源接口）
 *
 * 全部免登录公开接口（后端 ShareController C 端路由），无需 Blade-Auth。
 * 请求走 src/api/request.ts（axios + Taro），baseURL = TARO_APP_REQUEST_BASE_URL：
 * - weapp 生产直连 https://play.fight4beauty.com
 * - H5 dev 留空走 devServer /api 代理
 */

import request from './request'

/** 统一响应封套 { code, success, msg, data }（request 拦截器已 resolve response.data） */
interface Envelope<T> {
  code: number
  success: boolean
  msg: string
  data: T
}

interface Pagination<T> {
  records: T[]
  total: number
  current: number
  size: number
}

/** 图片代理 URL（对齐 frontApps tmdbImageUrl）：完整 URL 原样，/api/ 相对透传，TMDB 相对路径走代理 */
export function shareImageUrl(posterPath: string | null | undefined, size = 'w500'): string | null {
  if (!posterPath) return null
  if (/^https?:\/\//.test(posterPath)) return posterPath
  const base = process.env.TARO_APP_REQUEST_BASE_URL || ''
  if (posterPath.startsWith('/api/')) return `${base}${posterPath}`
  return `${base}/api/share/tmdb-image/t/p/${size}${posterPath}`
}

/** 平台标签映射（对齐前端 constants/share PLATFORM_LABELS 子集） */
export const PLATFORM_LABELS: Record<string, string> = {
  QUARK: '夸克',
  ALIYUN: '阿里云盘',
  BAIDU: '百度网盘',
  WEIYUN: '微云',
  UC: 'UC网盘',
  XUNLEI: '迅雷',
  LANZOU: '蓝奏云',
  '123PAN': '123云盘',
  MAGNET: '磁力/电驴',
}

/** 链接状态：0=未检测 1=有效 2=失效 3=检测异常 */
export const LINK_STATUS_LABEL: Record<number, { label: string; type: string }> = {
  0: { label: '待检测', type: 'default' },
  1: { label: '链接有效', type: 'success' },
  2: { label: '已失效', type: 'fail' },
  3: { label: '检测异常', type: 'warn' },
}

/** 资源广场作品卡（对齐前端 ShareItemCard） */
export interface ShareItemCard {
  id: string
  groupKey: string
  title: string
  kind: string
  seasonNumber: number
  externalSource: string | null
  externalId: string | null
  platform: string
  hasExtractCode: boolean
  linkStatus: number
  viewCount: number
  createdAt: string
  year: number | null
  posterPath: string | null
  rating: number | null
  fileCount: number | null
  totalSize: number | null
  versionCount: number
}

export interface SharePlatformOption {
  platform: string
  count: number
}

/** 作品版本行（对齐前端 ItemVersion） */
export interface ShareItemVersion {
  id: string
  title: string
  platform: string
  posterPath: string | null
  hasExtractCode: boolean
  linkStatus: number
  linkCheckedAt: string | null
  viewCount: number
  fileCount: number | null
  createdAt: string
  url?: string
  extractCode?: string | null
}

export interface ShareItemVersions {
  groupKey: string
  title: string | null
  kind: string
  seasonNumber: number
  externalSource: string | null
  externalId: string | null
  year: number | null
  posterPath: string | null
  rating: number | null
  overview: string | null
  versions: ShareItemVersion[]
}

/** 文件树节点（对齐后端 FileTreeNode） */
export interface FileTreeNode {
  name: string
  type: 'dir' | 'file'
  size?: number
  children?: FileTreeNode[]
  fid?: string
}

export interface ShareFileTree {
  version: number
  tree: FileTreeNode | null
  fileCount: number | null
  totalSize: number | null
  probedAt: string
  truncated?: boolean
}

/** 资源详情（对齐前端 ShareItem 关键字段子集） */
export interface ShareDetail {
  id: string
  title: string
  /** 后端统一产出的展示标题（刮削名或保守清洗原文），缺失时回退 title */
  displayTitle?: string | null
  url: string
  platform: string
  extractCode: string | null
  status: number
  linkStatus: number
  linkCheckedAt: string | null
  linkCheckReason: string | null
  viewCount: number
  sourceType: string
  createdAt: string
  fileTree: ShareFileTree | null
  tmdbMeta: {
    title?: string
    originalTitle?: string | null
    releaseDate?: string | null
    year?: number | null
    posterPath?: string | null
    overview?: string
    voteAverage?: number | null
    genres?: string[] | null
  } | null
}

/** 字节 → 人类可读 */
export function formatBytes(value: number | null | undefined): string {
  if (!value || value <= 0) return '大小未知'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.min(Math.floor(Math.log(value) / Math.log(1024)), units.length - 1)
  return `${value.toFixed(Math.floor(value / 1024 ** i) === 0 ? 2 : 0)} ${units[i]}`.replace('.00 ', ' ')
}

export interface SquareListParams {
  current?: number
  size?: number
  keyword?: string
  platform?: string
  sort?: string
}

/** R3-item 作品聚合列表（公开，读 share_item） */
export const listSquareItems = (params: SquareListParams) =>
  request<Envelope<Pagination<ShareItemCard>>>({
    url: '/api/share/items',
    method: 'get',
    params,
    ignoreLogin: true
  })

/** 平台筛选选项（公开口径：上架+有树） */
export const listSquarePlatforms = () =>
  request<Envelope<SharePlatformOption[]>>({
    url: '/api/share/platforms',
    method: 'get',
    ignoreLogin: true
  })

/** 同一条目的全部资源版本（活链优先） */
export const getItemVersions = (groupKey: string) =>
  request<Envelope<ShareItemVersions>>({
    url: `/api/share/items/versions/${encodeURIComponent(groupKey)}`,
    method: 'get',
    ignoreLogin: true
  })

/** 资源详情（含文件树；viewCount+1 并触发 TMDB 惰性富化） */
export const getShareDetail = (id: string) =>
  request<Envelope<ShareDetail>>({
    url: `/api/share/detail/${id}`,
    method: 'get',
    ignoreLogin: true
  })

/** 浏览上报（显式计数） */
export const reportShareView = (id: string) =>
  request<Envelope<boolean>>({
    url: `/api/share/view/${id}`,
    method: 'post',
    ignoreLogin: true
  })

/** 侵权投诉（免登录；reason 10~500 字，限频 1 分钟 3 次） */
export const submitShareReport = (data: { reportShareId: string; reportType?: 'infringement'; reason: string; contact?: string }) =>
  request<Envelope<boolean>>({
    url: '/api/share/report',
    method: 'post',
    data,
    ignoreLogin: true
  })

/** 资源统计（公开：上架总数/覆盖平台数/影视条目匹配数） */
export const getShareStats = () =>
  request<Envelope<{ totalShares: number; platformCount: number; movieCount: number }>>({
    url: '/api/share/stats',
    method: 'get',
    ignoreLogin: true
  })
