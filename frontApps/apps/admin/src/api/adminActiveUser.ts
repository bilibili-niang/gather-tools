/**
 * 真人活跃看板 API（方案 .docs/12-03/真人活跃看板方案.md）
 *
 * 只读聚合接口，契约对齐后端 ActiveUserController：
 *   GET /api/admin/active-users/overview?days=30
 * 只返回计数不返回 userId，前端不做任何用户明细下钻。
 */
import { bridgeT, reqResolve } from '@pkg/utils'
import type { ResponseChain } from '@pkg/utils'
import request from '@/api/request'

/** 逐日趋势行（与后端 DailyActive 同构） */
export interface DailyActive {
  /** YYYY-MM-DD 北京时间 */
  date: string
  /** 当日跨表去重活跃用户数 */
  dau: number
  /** 当日播放行为活跃数（分源，与 dau 有重叠） */
  play: number
  /** 当日点赞/收藏/评论活跃数（分源，与 dau 有重叠） */
  interaction: number
}

/** 真人活跃概览（与后端 ActiveUserOverview 同构） */
export interface ActiveUserOverview {
  dau: number
  wau: number
  mau: number
  totalActiveUsers: number
  daily: DailyActive[]
}

/** days 只控制趋势长度（7~90），WAU/MAU 口径固定 7/30 天 */
export const fetchActiveUserOverview = (
  days = 30
): Promise<ResponseChain<ActiveUserOverview> | null> =>
  reqResolve(request.get('/api/admin/active-users/overview', { params: { days } })).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('activeUser.loadFail', '获取真人活跃数据失败')
  })
