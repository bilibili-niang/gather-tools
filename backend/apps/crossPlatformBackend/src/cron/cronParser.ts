/**
 * 简化 Cron 表达式解析器（零依赖）
 *
 * 来源：.docs/08-26/定时任务系统需求实现文档.md §3.1 / §12.1-2
 *
 * 支持 5 字段：分 时 日 月 周
 * 每个字段支持：星号、星号/n 步进、a-b 范围、a,b,c 列表、单值
 * 周字段：0-7（0 和 7 都是周日）
 *
 * 不支持：秒字段、L/W/# 等高级语法（够用即可，避免引入 cron 依赖）
 */

interface FieldRange {
  min: number
  max: number
}

const FIELD_RANGES: FieldRange[] = [
  { min: 0, max: 59 },  // 分
  { min: 0, max: 23 },  // 时
  { min: 1, max: 31 },  // 日
  { min: 1, max: 12 },  // 月
  { min: 0, max: 7 }    // 周
]

/** 解析单个字段为允许值集合；非法返回 null */
function parseField(field: string, range: FieldRange): Set<number> | null {
  const values = new Set<number>()

  for (const part of field.split(',')) {
    let step = 1
    let body = part

    const stepIdx = part.indexOf('/')
    if (stepIdx >= 0) {
      body = part.slice(0, stepIdx)
      step = Number(part.slice(stepIdx + 1))
      if (!Number.isInteger(step) || step < 1) return null
    }

    let start: number
    let end: number

    if (body === '*') {
      start = range.min
      end = range.max
    } else if (body.includes('-')) {
      const [s, e] = body.split('-')
      start = Number(s)
      end = Number(e)
      if (!Number.isInteger(start) || !Number.isInteger(end)) return null
    } else {
      start = Number(body)
      if (!Number.isInteger(start)) return null
      end = stepIdx >= 0 ? range.max : start
    }

    if (start < range.min || end > range.max || start > end) return null

    for (let v = start; v <= end; v += step) {
      values.add(v === 7 && range.max === 7 ? 0 : v)
    }
  }

  return values.size > 0 ? values : null
}

export interface ParsedCron {
  minutes: Set<number>
  hours: Set<number>
  days: Set<number>
  months: Set<number>
  weekdays: Set<number>
}

/** 校验 cron 表达式合法性 */
export function validateCronExpression(expr: string): boolean {
  return parseCron(expr) !== null
}

/** 解析表达式；非法返回 null */
export function parseCron(expr: string): ParsedCron | null {
  const fields = expr.trim().split(/\s+/)
  if (fields.length !== 5) return null

  const sets: Set<number>[] = []
  for (let i = 0; i < 5; i++) {
    const set = parseField(fields[i], FIELD_RANGES[i])
    if (!set) return null
    sets.push(set)
  }

  return {
    minutes: sets[0],
    hours: sets[1],
    days: sets[2],
    months: sets[3],
    weekdays: sets[4]
  }
}

/** 调度时区：cron 字段一律按北京时间解释（2026-10-14 修正——容器 OS 是 UTC，
 *  此前用 getHours() 本地匹配导致「0 9,21 * * *」实际在北京 17:00/05:00 触发，
 *  邮件日报「早9点」迟到 8 小时）。Intl 取上海墙钟字段，逐分钟搜索语义不变 */
const SCHED_TZ = 'Asia/Shanghai'
const tzFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: SCHED_TZ, hour12: false,
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit'
})

/** 取时刻在调度时区下的 {year,month,day,hour,minute,weekday} */
function partsInSchedTz(d: Date): { year: number; month: number; day: number; hour: number; minute: number; weekday: number } {
  const p = Object.fromEntries(tzFormatter.formatToParts(d).map(x => [x.type, x.value])) as Record<string, string>
  return {
    year: Number(p.year),
    month: Number(p.month),
    day: Number(p.day),
    hour: Number(p.hour) % 24, // en-US 会把 0 点格式化成 24
    minute: Number(p.minute),
    weekday: new Date(`${p.year}-${p.month}-${p.day}T12:00:00Z`).getUTCDay()
  }
}

/** 匹配某一时刻（不含“日/周同为 *”的 cron 语义修正，见 matchesDayOfWeek） */
function matches(parsed: ParsedCron, d: Date): boolean {
  const p = partsInSchedTz(d)
  if (!parsed.months.has(p.month)) return false
  if (!parsed.hours.has(p.hour)) return false
  if (!parsed.minutes.has(p.minute)) return false
  return matchesDayOfMonthAndWeek(parsed, p)
}

/**
 * cron 标准“日/周”语义：
 * - 日和周都为 * → 每天匹配
 * - 日为 *（周受限）→ 仅按周匹配
 * - 周为 *（日受限）→ 仅按日匹配
 * - 两者都受限 → 任一匹配即可
 */
function matchesDayOfMonthAndWeek(parsed: ParsedCron, d: ReturnType<typeof partsInSchedTz>): boolean {
  const dayRestricted = parsed.days.size !== 31
  // 周字段的 7 会在 parseField 归一为 0，全集为 {0..6} 共 7 个
  const weekRestricted = parsed.weekdays.size !== 7
  const dayMatch = parsed.days.has(d.day)
  const weekMatch = parsed.weekdays.has(d.weekday)

  if (!dayRestricted && !weekRestricted) return true
  if (dayRestricted && !weekRestricted) return dayMatch
  if (!dayRestricted && weekRestricted) return weekMatch
  return dayMatch || weekMatch
}

/**
 * 计算下一次执行时间（从 from 的下一分钟开始逐分钟搜索）
 *
 * 上限 366 天，避免死循环；未找到返回 null。
 * 逐分钟搜索在“每 N 分钟”这类高频表达式下最多遍历几步，
 * 在“2月30日”这类永不命中表达式下会在 366 天处截断。
 */
export function getNextRun(expr: string, from: Date = new Date()): Date | null {
  const parsed = parseCron(expr)
  if (!parsed) return null

  const cursor = new Date(from.getTime())
  cursor.setSeconds(0, 0)
  cursor.setMinutes(cursor.getMinutes() + 1)

  const limit = new Date(from.getTime() + 366 * 24 * 60 * 60 * 1000)
  while (cursor <= limit) {
    if (matches(parsed, cursor)) return new Date(cursor.getTime())
    cursor.setMinutes(cursor.getMinutes() + 1)
  }
  return null
}
