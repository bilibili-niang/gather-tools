/**
 * 真人活跃统计 Service（方案 .docs/12-03/真人活跃看板方案.md）
 *
 * 真人 = 登录态产生过业务行为的在册用户；公开 GET / 注册 / 后台操作一律不算。
 * 数据源：播放心跳（userPlayHistory.updatedAt）+ 博客互动（blog_user_action.createdAt）
 *       + 评论（blog_comment.createdAt），按 userId 跨表去重。
 *
 * 口径：DAU=今日去重、WAU=近 7 自然日去重、MAU=近 30 自然日去重，日界 Asia/Shanghai。
 */
import { activeUserRepository } from '@/repository/ActiveUserRepository'
import type { ActivityRow } from '@/repository/ActiveUserRepository'

export interface DailyActive {
  /** YYYY-MM-DD（北京时间） */
  date: string
  /** 跨表去重后的当日活跃用户数 */
  dau: number
  /** 仅播放行为活跃数（分源，与 dau 有重叠，仅参考） */
  play: number
  /** 仅点赞/收藏/评论活跃数（分源，与 dau 有重叠，仅参考） */
  interaction: number
}

export interface ActiveUserOverview {
  dau: number
  wau: number
  mau: number
  /** 查询窗口 days 内去重真人总数 */
  totalActiveUsers: number
  daily: DailyActive[]
}

const DAY_MS = 24 * 60 * 60 * 1000
const MAX_MAU_DAYS = 30

/** 北京时间自然日 YYYY-MM-DD（库内 DATETIME 为北京墙钟，不额外 CONVERT_TZ） */
const beijingDate = (ts: number): string => new Date(ts + 8 * 60 * 60 * 1000).toISOString().slice(0, 10)

type DaySetMap = Map<string, Set<string>>

const addUserId = (map: DaySetMap, date: string, userId: string): void => {
  let set = map.get(date)
  if (!set) {
    set = new Set<string>()
    map.set(date, set)
  }
  set.add(userId)
}

const unionSize = (map: DaySetMap, dates: string[]): number => {
  const all = new Set<string>()
  for (const date of dates) {
    for (const userId of map.get(date) || []) all.add(userId)
  }
  return all.size
}

const indexRows = (rows: ActivityRow[], validIds: Set<string>, map: DaySetMap, totalMap: DaySetMap): void => {
  for (const row of rows) {
    if (!validIds.has(row.userId)) continue
    const date = String(row.date)
    addUserId(map, date, row.userId)
    addUserId(totalMap, date, row.userId)
  }
}

export class ActiveUserService {
  /** 真人活跃概览：days 只控制趋势长度（7~90），WAU/MAU 口径固定 7/30 天 */
  async overview(days: number): Promise<ActiveUserOverview> {
    const now = Date.now()
    // 日期轴至少覆盖 MAU 的 30 天，用户选 90 天时按窗口扩展；多取 2 天余量覆盖时区边界
    const span = Math.max(MAX_MAU_DAYS, days)
    const since = new Date(now - (span + 2) * DAY_MS)
    const { play, interaction, validUserIds } = await activeUserRepository.listActivityRows(since)
    const validIds = new Set(validUserIds)

    const playByDay: DaySetMap = new Map()
    const interactionByDay: DaySetMap = new Map()
    const activeByDay: DaySetMap = new Map()
    indexRows(play, validIds, playByDay, activeByDay)
    indexRows(interaction, validIds, interactionByDay, activeByDay)

    // 以今日为锚点向前生成连续日期轴，缺失日补 0；至少 30 天以支撑固定口径的 MAU
    const todayTs = Date.parse(`${beijingDate(now)}T00:00:00Z`)
    const allDates = Array.from({ length: span }, (_, i) =>
      new Date(todayTs - (span - 1 - i) * DAY_MS).toISOString().slice(0, 10)
    )
    const trendDates = allDates.slice(-days)

    const daily: DailyActive[] = trendDates.map(date => ({
      date,
      dau: activeByDay.get(date)?.size || 0,
      play: playByDay.get(date)?.size || 0,
      interaction: interactionByDay.get(date)?.size || 0
    }))

    const mauDates = allDates.slice(-MAX_MAU_DAYS)
    const wauDates = allDates.slice(-7)

    return {
      dau: activeByDay.get(allDates[allDates.length - 1])?.size || 0,
      wau: unionSize(activeByDay, wauDates),
      mau: unionSize(activeByDay, mauDates),
      totalActiveUsers: unionSize(activeByDay, trendDates),
      daily
    }
  }
}

export const activeUserService = new ActiveUserService()
