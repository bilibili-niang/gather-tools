/**
 * 北京墙钟时间工具真源（2026-11-30 时区治理 —— 消除 Date.now()+8h 手写分散）
 *
 * ⚠️ 时区铁律：
 *   1. 所有 +8h 移位 **仅用于 getUTCHours/getUTCMinutes/toISOString 读墙钟字符串**，
 *      禁止把移位后的 Date 直接传给 Sequelize（会叠加 ORM timezone: '+08:00' 双移位）
 *   2. 持久化一律用 ORM 直传原始 Date，由 models 层 timezone 统一序列化
 *
 * ⚠️ 日期串取星期的坑：`new Date('YYYY-MM-DDT00:00:00+08:00').getUTCDay()`
 * 读到的是 UTC 时刻的星期（北京周一凌晨 = UTC 周日）——必须取该日历日本身，
 * 用正午 UTC 锚定（`T12:00:00Z` 落在同一日历日，getUTCDay 即北京星期）。
 */

/**
 * 返回"当前北京时间墙钟"的 Date 对象。
 * 仅用于 getUTCHours()/toISOString() 读字符串字段，禁止直接持久化。
 */
export const getBeijingNow = (): Date =>
  new Date(Date.now() + 8 * 3600 * 1000)

/** YYYY-MM-DD（北京墙钟日期串） */
export const todayBeijing = (): string =>
  getBeijingNow().toISOString().slice(0, 10)

/** 当前北京小时（0~23，用于 15 点界 slot 自动判定等） */
export const getBeijingHour = (): number =>
  getBeijingNow().getUTCHours()

/** YYYY-MM-DD HH:mm（北京墙钟，用于邮件/日志展示） */
export const getBeijingHHmm = (): string => {
  const now = getBeijingNow()
  return `${String(now.getUTCHours()).padStart(2, '0')}:${String(now.getUTCMinutes()).padStart(2, '0')}`
}

/** YYYY-MM-DD（北京墙钟日期串）是否为周六/周日 */
export const isBeijingWeekend = (dateStr: string): boolean => {
  const day = new Date(`${dateStr}T12:00:00Z`).getUTCDay()
  return day === 0 || day === 6
}
