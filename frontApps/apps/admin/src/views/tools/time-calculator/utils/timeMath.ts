// 时间计算器计算内核（纯函数，可单测）
// 口径对齐需求文档 §4.2/FR-B/FR-C：
//   - 间隔分解：天/时/分/秒（参考站同款 floor 拆分）
//   - 区间统计：总天数含首尾；工作日支持「调休口径」（restDays 视为休、workDays 视为班）
//   - 自然周数 = ceil(总天数 / 7)（对齐参考站实测：8 天 → 2、31 天 → 5）
//   - 节假日清单列出区间内每一个法定休息日（真实连休口径，比参考站 3 天简化规则更准）
//   - 倒置区间自动交换并打 swapped 标记（FR-B7）
import type { Dayjs } from 'dayjs'
import dayjs from 'dayjs'
import { HOLIDAYS, HOLIDAY_YEARS } from '@/constants/holidays'

export type WorkdayMode = 'tiaoxiu' | 'weekday'
export type OffsetUnit = 'second' | 'minute' | 'hour' | 'day' | 'week'

/** 各单位数量上限（结果恒落在 0001~9999 年，物理消灭溢出，Q3 分档） */
export const OFFSET_LIMITS: Record<OffsetUnit, number> = {
  second: 1e9,
  minute: 1e7,
  hour: 1e5,
  day: 1e4,
  week: 1e4
}

/** 区间跨度上限（天，≈100 年），超出拒绝统计遍历防卡顿 */
export const MAX_RANGE_DAYS = 36500

export const WEEKDAY_CN = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'] as const

export interface IntervalBreakdown {
  days: number
  hours: number
  minutes: number
  seconds: number
}

export interface RangeStats {
  /** 总天数（含首尾） */
  totalDays: number
  /** 工作日（随口径变化） */
  workdays: number
  /** 周末（自然周六/周日，两口径一致） */
  weekendDays: number
  /** 自然周数 = ceil(总天数/7) */
  weeks: number
}

export interface HolidayHit {
  name: string
  date: string
  weekday: string
}

export interface DiffResult {
  /** 倒置区间已自动交换 */
  swapped: boolean
  breakdown: IntervalBreakdown
  totalHours: number
  totalMinutes: number
  totalSeconds: number
  stats: RangeStats
  /** 区间内法定休息日逐日清单（按日期升序） */
  holidays: HolidayHit[]
  /** 区间覆盖但数据未收录的年份（FR-D6 降级提示用） */
  missingYears: number[]
  /** 跨度超上限（拒绝统计遍历，仅给间隔） */
  tooLarge: boolean
}

export interface OffsetResult {
  result: Dayjs
  /** 相对描述，如「约 3 周后 · 星期四」（FR-C7） */
  relativeLabel: string
}

interface YearSets {
  /** 日期 → 节假日名（含假日当天与全部 restDays） */
  restMap: Map<string, string>
  /** 调休补班日集合 */
  extraWork: Set<string>
}

const YEAR_SETS_CACHE = new Map<number, YearSets>()

function getYearSets(year: number): YearSets {
  let sets = YEAR_SETS_CACHE.get(year)
  if (!sets) {
    const restMap = new Map<string, string>()
    const extraWork = new Set<string>()
    for (const h of HOLIDAYS) {
      if (!h.date.startsWith(String(year))) continue
      restMap.set(h.date, h.name)
      for (const d of h.restDays ?? []) restMap.set(d, h.name)
      for (const d of h.workDays ?? []) extraWork.add(d)
    }
    sets = { restMap, extraWork }
    YEAR_SETS_CACHE.set(year, sets)
  }
  return sets
}

/** 统一展示格式 */
export const formatDateTime = (d: Dayjs): string => d.format('YYYY-MM-DD HH:mm:ss')

/** 两个时间的间隔 + 区间统计（含节假日清单与未收录年份） */
export function computeDiff(start: Dayjs, end: Dayjs, mode: WorkdayMode): DiffResult {
  const swapped = end.isBefore(start)
  const [a, b] = swapped ? [end, start] : [start, end]

  const totalSeconds = Math.max(0, b.diff(a, 'second'))
  const breakdown: IntervalBreakdown = {
    days: Math.floor(totalSeconds / 86400),
    hours: Math.floor((totalSeconds % 86400) / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: totalSeconds % 60
  }

  const totalDays = b.startOf('day').diff(a.startOf('day'), 'day') + 1
  const tooLarge = totalDays > MAX_RANGE_DAYS

  let workdays = 0
  let weekendDays = 0
  const holidays: HolidayHit[] = []

  if (!tooLarge) {
    const cursor = a.startOf('day')
    for (let d = cursor; !d.isAfter(b.startOf('day')); d = d.add(1, 'day')) {
      const dateStr = d.format('YYYY-MM-DD')
      const dow = d.day()
      const isWeekend = dow === 0 || dow === 6
      if (isWeekend) weekendDays += 1

      const sets = getYearSets(d.year())
      const holidayName = sets.restMap.get(dateStr)
      const isRest = holidayName !== undefined

      // 调休口径：休息优先——命中 restMap 一律视为休（历史数据里 9-27 同挂「中秋休/国庆补班」，
      // rest 优先避免同日既休又班）；周末仅在补班集合里才算工作日；工作日非休即班
      const isWork =
        mode === 'weekday'
          ? !isWeekend
          : isRest
            ? false
            : isWeekend
              ? sets.extraWork.has(dateStr)
              : true
      if (isWork) workdays += 1

      if (isRest) holidays.push({ name: holidayName, date: dateStr, weekday: WEEKDAY_CN[dow] })
    }
  }

  const missingYears: number[] = []
  for (let y = a.year(); y <= b.year(); y += 1) {
    if (!HOLIDAY_YEARS.includes(y)) missingYears.push(y)
  }

  return {
    swapped,
    breakdown,
    totalHours: Math.floor(totalSeconds / 3600),
    totalMinutes: Math.floor(totalSeconds / 60),
    totalSeconds,
    stats: { totalDays, workdays, weekendDays, weeks: Math.ceil(totalDays / 7) },
    holidays,
    missingYears,
    tooLarge
  }
}

/** 时间加减（方向 + 数量 + 单位）。数量按 OFFSET_LIMITS 钳制，非法输入归零 */
export function computeOffset(
  base: Dayjs,
  direction: 'add' | 'sub',
  amount: number,
  unit: OffsetUnit
): OffsetResult {
  const limit = OFFSET_LIMITS[unit]
  const safeAmount = Math.min(Math.max(Math.floor(Number.isFinite(amount) ? amount : 0), 0), limit)
  const signed = direction === 'add' ? safeAmount : -safeAmount
  const result = base.add(signed, unit)
  return { result, relativeLabel: buildRelativeLabel(result, base) }
}

/** 相对描述：「约 3 周后 · 星期四」/「就是现在 · 星期三」（FR-C7） */
export function buildRelativeLabel(result: Dayjs, base: Dayjs): string {
  const weekday = WEEKDAY_CN[result.day()]
  const diffSeconds = result.diff(base, 'second')
  if (diffSeconds === 0) return `就是现在 · ${weekday}`
  const ahead = diffSeconds > 0
  const abs = Math.abs(diffSeconds)
  const text =
    abs < 60
      ? `${abs} 秒`
      : abs < 3600
        ? `${Math.round(abs / 60)} 分钟`
        : abs < 86400
          ? `${Math.round(abs / 3600)} 小时`
          : abs < 604800
            ? `${Math.round(abs / 86400)} 天`
            : `${Math.round(abs / 604800)} 周`
  return `约 ${text}${ahead ? '后' : '前'} · ${weekday}`
}

export { dayjs }
export type { Dayjs }
