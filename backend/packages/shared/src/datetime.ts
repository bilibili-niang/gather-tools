/**
 * 日期时间工具
 * 提供日期格式化函数
 */

/**
 * 补零函数
 */
function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`
}

/**
 * 格式化日期时间为 yyyy-MM-dd HH:mm:ss
 * @param input Date 对象、ISO 字符串或时间戳
 * @returns 格式化后的字符串，或 null（输入无效时）
 */
export function formatDateTime(input?: Date | string | number | null): string | null {
  if (!input) return null
  const d = new Date(input)
  if (isNaN(d.getTime())) return null
  const year = d.getFullYear()
  const month = pad2(d.getMonth() + 1)
  const day = pad2(d.getDate())
  const hour = pad2(d.getHours())
  const minute = pad2(d.getMinutes())
  const second = pad2(d.getSeconds())
  return `${year}-${month}-${day} ${hour}:${minute}:${second}`
}

/**
 * 格式化日期为 yyyy-MM-dd
 * @param input Date 对象、ISO 字符串或时间戳
 * @returns 格式化后的字符串，或 null（输入无效时）
 */
export function formatDate(input?: Date | string | number | null): string | null {
  if (!input) return null
  const d = new Date(input)
  if (isNaN(d.getTime())) return null
  const year = d.getFullYear()
  const month = pad2(d.getMonth() + 1)
  const day = pad2(d.getDate())
  return `${year}-${month}-${day}`
}
