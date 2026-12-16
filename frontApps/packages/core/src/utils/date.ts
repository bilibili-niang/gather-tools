export const pad = (n: number) => String(n).padStart(2, '0')

/** 展示口径：北京时间（UTC+8），输出与浏览器时区无关（2026-10-23 管理后台时间展示统一） */
export const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000

/** 无时区标记的墙钟串："2026-10-23"、"2026-10-23 11:00"、"2026/10/23T11:00:00.123" 等 */
const NAIVE_DATETIME_RE = /^\d{4}[-/]\d{1,2}[-/]\d{1,2}(?:[ T]\d{1,2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?)?$/
/** 时区标记：Z 结尾或 ±HH:mm / ±HHMM 偏移 */
const HAS_TZ_RE = /(?:[zZ]|[+-]\d{2}:?\d{2})$/

/**
 * 任意输入 → Date 时刻：
 * - Date / 毫秒时间戳 → 原样
 * - 带时区标记（Z / ±HH:mm）→ 按标记解析为绝对时刻
 * - 无时区 naive 串 → 按北京时间墙钟解释（后端 MySQL timezone +08:00，库内 DATETIME 即北京墙钟；
 *   Sequelize 序列化后的串才带 Z，两种口径在此归一）
 */
const resolveDate = (input: string | number | Date): Date | null => {
  if (input instanceof Date) return input
  if (typeof input === 'number') return new Date(input)
  const s = String(input).trim()
  if (!s) return null
  if (!HAS_TZ_RE.test(s) && NAIVE_DATETIME_RE.test(s)) {
    const normalized = s.replace(/\//g, '-').replace(' ', 'T')
    const withTime = normalized.length === 10 ? `${normalized}T00:00:00` : normalized
    return new Date(`${withTime}+08:00`)
  }
  const d = new Date(s)
  return isNaN(d.getTime()) ? null : d
}

/**
 * 格式化为北京时间字符串，pattern 支持 YYYY MM DD HH mm ss。
 * 实现用「+8 偏移后的 UTC 字段」，避免依赖浏览器时区（getHours 系）。
 */
export const formatDate = (input: string | number | Date, pattern = 'YYYY-MM-DD HH:mm:ss') => {
  const d = resolveDate(input)
  if (!d) return ''
  const b = new Date(d.getTime() + BEIJING_OFFSET_MS)
  const map: Record<string, string> = {
    YYYY: String(b.getUTCFullYear()),
    MM: pad(b.getUTCMonth() + 1),
    DD: pad(b.getUTCDate()),
    HH: pad(b.getUTCHours()),
    mm: pad(b.getUTCMinutes()),
    ss: pad(b.getUTCSeconds())
  }
  return pattern.replace(/YYYY|MM|DD|HH|mm|ss/g, (k) => map[k])
}

export const fromISOToDateTime = (iso: string) => formatDate(iso, 'YYYY-MM-DD HH:mm:ss')
