/** 展示格式化工具 */

/** 文件大小：B/KB/MB/GB/TB，1024 进制，保留 1 位小数（不足 1KB 显示整数 B） */
export function formatFileSize(size: number): string {
  if (!Number.isFinite(size) || size < 0) return '0 B'
  if (size < 1024) return `${Math.round(size)} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = size
  let unit = 'B'
  for (const u of units) {
    value /= 1024
    unit = u
    if (value < 1024) break
  }
  return `${value.toFixed(value >= 100 ? 0 : 1)} ${unit}`
}

/** 最后打开时间的展示口径：今天显示时刻，今年显示月日，往年带年份 */
export function formatLastOpened(timestamp: number, now: number = Date.now()): string {
  const d = new Date(timestamp)
  const n = new Date(now)
  const sameDay = d.toDateString() === n.toDateString()
  const sameYear = d.getFullYear() === n.getFullYear()
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`
  if (sameDay) return `今天 ${hm}`
  const md = `${d.getMonth() + 1}月${d.getDate()}日`
  return sameYear ? `${md} ${hm}` : `${d.getFullYear()}年${md} ${hm}`
}

function pad(n: number): string {
  return String(n).padStart(2, '0')
}

/** 路径去文件名的目录部分 */
export function dirNameOf(path: string): string {
  const idx = Math.max(path.lastIndexOf('\\'), path.lastIndexOf('/'))
  return idx > 0 ? path.slice(0, idx) : path
}
