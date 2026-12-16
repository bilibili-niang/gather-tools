/**
 * Cron 表达式前端工具 —— 与后端 src/cron/cronParser.ts 同规则的 5 字段实现
 *
 * 后端只支持 5 字段（分 时 日 月 周），支持星号、星号/n 步进、a-b 范围、a,b,c 列表；
 * 不支持秒与 L/W/# 高级语法。此文件提供：
 *   - validateCronExpression / getNextRun：与后端同规则校验 + 下次执行时间预览
 *   - CRON_PRESETS：常用表达式快捷模板
 */

interface FieldRange {
  min: number
  max: number
}

const FIELD_RANGES: FieldRange[] = [
  { min: 0, max: 59 }, // 分
  { min: 0, max: 23 }, // 时
  { min: 1, max: 31 }, // 日
  { min: 1, max: 12 }, // 月
  { min: 0, max: 7 } // 周（0 和 7 都是周日）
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

interface ParsedCron {
  minutes: Set<number>
  hours: Set<number>
  days: Set<number>
  months: Set<number>
  weekdays: Set<number>
}

/** 解析表达式；非法返回 null */
function parseCron(expr: string): ParsedCron | null {
  const fields = expr.trim().split(/\s+/)
  if (fields.length !== 5) return null

  const sets: Set<number>[] = []
  for (let i = 0; i < 5; i++) {
    const set = parseField(fields[i], FIELD_RANGES[i])
    if (!set) return null
    sets.push(set)
  }

  return { minutes: sets[0], hours: sets[1], days: sets[2], months: sets[3], weekdays: sets[4] }
}

/** 校验 cron 表达式合法性（5 字段） */
export function validateCronExpression(expr: string): boolean {
  return parseCron(expr) !== null
}

/** cron 标准「日/周」语义：都为 * 每天匹配；单边受限按受限边；双边受限任一匹配 */
function matchesDayOfMonthAndWeek(parsed: ParsedCron, d: Date): boolean {
  const dayRestricted = parsed.days.size !== 31
  const weekRestricted = parsed.weekdays.size !== 7
  const dayMatch = parsed.days.has(d.getDate())
  const weekMatch = parsed.weekdays.has(d.getDay())

  if (!dayRestricted && !weekRestricted) return true
  if (dayRestricted && !weekRestricted) return dayMatch
  if (!dayRestricted && weekRestricted) return weekMatch
  return dayMatch || weekMatch
}

function matches(parsed: ParsedCron, d: Date): boolean {
  if (!parsed.months.has(d.getMonth() + 1)) return false
  if (!parsed.hours.has(d.getHours())) return false
  if (!parsed.minutes.has(d.getMinutes())) return false
  return matchesDayOfMonthAndWeek(parsed, d)
}

/**
 * 计算下一次执行时间（从 from 的下一分钟开始逐分钟搜索，上限 366 天）
 * 与后端 cronParser.getNextRun 同语义；永不命中返回 null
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

/** 常用表达式快捷模板（表单一键填入） */
export const CRON_PRESETS: Array<{ label: string; labelKey: string; expr: string }> = [
  { label: '每分钟', labelKey: 'common.cronPreset.everyMinute', expr: '* * * * *' },
  { label: '每 5 分钟', labelKey: 'common.cronPreset.every5Min', expr: '*/5 * * * *' },
  { label: '每 30 分钟', labelKey: 'common.cronPreset.every30Min', expr: '*/30 * * * *' },
  { label: '每小时', labelKey: 'common.cronPreset.hourly', expr: '0 * * * *' },
  { label: '每天 9 点', labelKey: 'common.cronPreset.daily9', expr: '0 9 * * *' },
  { label: '每天凌晨 3 点', labelKey: 'common.cronPreset.daily3am', expr: '0 3 * * *' },
  { label: '工作日 9 点', labelKey: 'common.cronPreset.weekday9', expr: '0 9 * * 1-5' }
]
