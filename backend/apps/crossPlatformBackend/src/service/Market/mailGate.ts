/**
 * 邮件静默闸（T1-6，.docs/11-12/市场情报研判深化需求.md）
 *
 * 静默窗（cron_config `mail_quiet_hours`，默认午休 12:00-13:00 与夜间 22:00-09:00）内：
 * - normal 级（medium 事件联动、日报类）跳过——信息仍在页面/列表可见，日报每日本来就有汇总兜底
 * - critical（阈值异动、high 事件、研判联动）不受限——宁可吵不可漏
 *
 * 窗口配置形态：[{ start: 'HH:mm', end: 'HH:mm' }]，支持跨零点（end <= start 视为跨天段）。
 * 静默判定只看北京墙钟（market 域口径，与 Date +8h 读字符串同模式）。
 */
import CronConfigRepository from '@/repository/CronConfigRepository'

export type MailPriority = 'critical' | 'normal'

interface QuietWindow {
  start: string
  end: string
}

const DEFAULT_WINDOWS: QuietWindow[] = [
  { start: '12:00', end: '13:00' },
  { start: '22:00', end: '09:00' }
]

const repo = new CronConfigRepository()

const toMinutes = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number)
  return (h || 0) * 60 + (m || 0)
}

/** 是否落在静默窗（北京墙钟）；窗口非法/缺配置时用默认窗 */
export async function isQuietNow(): Promise<boolean> {
  const windows = await repo.getJson<QuietWindow[]>('mail_quiet_hours', DEFAULT_WINDOWS)
  const now = new Date(Date.now() + 8 * 3600 * 1000)
  const minutes = now.getUTCHours() * 60 + now.getUTCMinutes()
  return windows.some(w => {
    const s = toMinutes(w.start)
    const e = toMinutes(w.end)
    if (!Number.isFinite(s) || !Number.isFinite(e)) return false
    return s <= e ? minutes >= s && minutes < e : minutes >= s || minutes < e // 跨零点段
  })
}

/** 发送闸：critical 恒放行；normal 静默窗内跳过（返回 false，调用方记日志不重试） */
export async function shouldSendNow(priority: MailPriority): Promise<boolean> {
  if (priority === 'critical') return true
  return !(await isQuietNow())
}
