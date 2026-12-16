/**
 * 日报渲染共用格式化（2026-10-27 抽离——原 HTML/Text 渲染器各持一份逐字相同的 fmt）。
 * 北京时间墙钟，与库内时区口径一致（config/db.ts timezone: '+08:00'）。
 */
export function fmtReportTime(iso: string): string {
  return new Date(iso).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })
}
