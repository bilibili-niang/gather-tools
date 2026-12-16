import { formatDate as coreFormatDate } from '@pkg/core'
import { bridgeT } from '@pkg/utils'
import { HOLIDAYS, type Holiday } from '@/constants/holidays'

export interface WorkSchedule {
  startTime: string
  endTime: string
  payDay: number
}

interface CountdownTarget {
  target: Date
  status: string
  targetLabel: string
}

export const DEFAULT_WORK_SCHEDULE: WorkSchedule = {
  startTime: '09:00',
  endTime: '18:00',
  payDay: 10
}
const WORK_SCHEDULE_STORAGE_KEY = 'holiday-page:work-schedule'
export const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/

// ==================== 工具函数 ====================

export function daysBetween(date1: Date, date2: Date): number {
  const msPerDay = 24 * 60 * 60 * 1000
  const utc1 = Date.UTC(date1.getFullYear(), date1.getMonth(), date1.getDate())
  const utc2 = Date.UTC(date2.getFullYear(), date2.getMonth(), date2.getDate())
  return Math.floor((utc2 - utc1) / msPerDay)
}

export const formatDate = (date: Date): string => coreFormatDate(date, 'YYYY-MM-DD')

function isWeekend(date: Date): boolean {
  const day = date.getDay()
  return day === 0 || day === 6
}

export function readWorkSchedule(): WorkSchedule {
  try {
    const raw = localStorage.getItem(WORK_SCHEDULE_STORAGE_KEY)
    if (!raw) return { ...DEFAULT_WORK_SCHEDULE }
    const parsed = JSON.parse(raw) as Partial<WorkSchedule>
    const startTime = TIME_PATTERN.test(parsed.startTime || '') ? parsed.startTime! : DEFAULT_WORK_SCHEDULE.startTime
    const endTime = TIME_PATTERN.test(parsed.endTime || '') ? parsed.endTime! : DEFAULT_WORK_SCHEDULE.endTime
    const payDay = Math.min(28, Math.max(1, Number(parsed.payDay) || DEFAULT_WORK_SCHEDULE.payDay))
    return timeToMinutes(startTime) < timeToMinutes(endTime)
      ? { startTime, endTime, payDay }
      : { ...DEFAULT_WORK_SCHEDULE }
  } catch {
    return { ...DEFAULT_WORK_SCHEDULE }
  }
}

export function persistWorkSchedule(schedule: WorkSchedule): boolean {
  try {
    localStorage.setItem(WORK_SCHEDULE_STORAGE_KEY, JSON.stringify(schedule))
    return true
  } catch {
    return false
  }
}

export function timeToMinutes(time: string): number {
  const [hours, minutes] = time.split(':').map(Number)
  return hours * 60 + minutes
}

export function formatCountdown(seconds: number): string {
  const safeSeconds = Math.max(0, seconds)
  const days = Math.floor(safeSeconds / 86400)
  const hours = Math.floor((safeSeconds % 86400) / 3600)
  const minutes = Math.floor((safeSeconds % 3600) / 60)
  const remainingSeconds = safeSeconds % 60
  const dayUnit = bridgeT('holiday.unit.day', '天')
  return `${days > 0 ? `${days}${dayUnit} ` : ''}${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(remainingSeconds).padStart(2, '0')}`
}

export function getWorkdayTarget(now: Date, schedule: WorkSchedule): CountdownTarget {
  const startMinutes = timeToMinutes(schedule.startTime)
  const endMinutes = timeToMinutes(schedule.endTime)
  const todayMinutes = now.getHours() * 60 + now.getMinutes()
  const targetDay = new Date(now)
  let status = bridgeT('holiday.status.offWork', '距离下班')
  if (isWeekend(now) || todayMinutes >= endMinutes) {
    targetDay.setDate(targetDay.getDate() + 1)
    while (isWeekend(targetDay)) targetDay.setDate(targetDay.getDate() + 1)
    status = bridgeT('holiday.status.nextWorkdayOffwork', '下个工作日下班')
  } else if (todayMinutes < startMinutes) {
    status = bridgeT('holiday.status.beforeWork', '今日上班前')
  }
  const [hours, minutes] = schedule.endTime.split(':').map(Number)
  targetDay.setHours(hours, minutes, 0, 0)
  return { target: targetDay, status, targetLabel: formatDate(targetDay) }
}

export function getPaydayTarget(now: Date, payDay: number): CountdownTarget {
  const target = new Date(now.getFullYear(), now.getMonth(), payDay, 18, 0, 0, 0)
  if (target <= now) target.setMonth(target.getMonth() + 1)
  return { target, status: bridgeT('holiday.status.toPayday', '距离发薪'), targetLabel: formatDate(target) }
}

// ==================== 节假日计算逻辑 ====================

const sortedHolidays = [...HOLIDAYS].sort((a, b) => a.date.localeCompare(b.date))

export function getNextHoliday(): { holiday: Holiday; daysLeft: number } | null {
  const today = new Date()
  today.setHours(0, 0, 0, 0)

  for (const holiday of sortedHolidays) {
    const holidayDate = new Date(holiday.date)
    holidayDate.setHours(0, 0, 0, 0)
    const diff = daysBetween(today, holidayDate)
    if (diff >= 0) {
      return { holiday, daysLeft: diff }
    }
  }

  const nextYear = new Date(today)
  nextYear.setFullYear(nextYear.getFullYear() + 1)
  const newYearHoliday = HOLIDAYS.find(h => h.name === '元旦' && h.date.startsWith(String(nextYear.getFullYear())))
  if (newYearHoliday) {
    const holidayDate = new Date(newYearHoliday.date)
    holidayDate.setHours(0, 0, 0, 0)
    return { holiday: newYearHoliday, daysLeft: daysBetween(today, holidayDate) }
  }

  return null
}

export function getYearHolidays(year: number): Holiday[] {
  return HOLIDAYS.filter(h => h.date.startsWith(String(year)))
}

export function getRemainingWorkDays(): number {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  const endOfYear = new Date(today.getFullYear(), 11, 31)
  let count = 0
  const current = new Date(today)

  while (current <= endOfYear) {
    const dateStr = formatDate(current)
    const isHoliday = HOLIDAYS.some(h => h.restDays?.includes(dateStr))
    const isWorkDayMakeup = HOLIDAYS.some(h => h.workDays?.includes(dateStr))

    if (!isHoliday && !isWorkDayMakeup && !isWeekend(current)) {
      count++
    }
    current.setDate(current.getDate() + 1)
  }

  return count
}
