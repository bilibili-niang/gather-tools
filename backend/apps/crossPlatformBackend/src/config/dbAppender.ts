import type { LoggingEvent } from 'log4js'

/**
 * log4js 数据库 appender：日志批量写入 app_log 表
 *
 * 设计要点：
 * - log4js appender 为同步签名，DB 写入异步 → 内存缓冲队列 + 定时批量 flush
 * - fail-silent：flush 失败时缓冲保留待下轮重试（队列满则丢最旧），
 *   并仅在控制台告警一次 —— 避免「DB 故障 → 日志写失败 → 记错误 → 再失败」循环
 * - 懒加载 DB：log4js 初始化远早于 Sequelize，repository 在首次 flush 时动态 import
 * - 模块前缀 [xxx] 提取为 category（跳过 [IP:...]），无前缀回退 logger category 名
 */

const QUEUE_LIMIT = 10000
const FLUSH_INTERVAL_MS = 2000

/** LOG_DB=false 时 appender 直丢弃（本地 dev 连远程库场景：不污染生产 app_log 统计，2026-11-18） */
const isDbLogDisabled = () => process.env.LOG_DB === 'false'

interface BufferedLog {
  level: string
  category: string
  message: string
  context: null
}

let buffer: BufferedLog[] = []
let flushing = false
let warnedOnce = false
let flushTimer: ReturnType<typeof setInterval> | null = null

const extractCategory = (message: string, fallback: string): string => {
  const match = message.match(/^\[([^\]]{2,20})\]/)
  if (match && !/^IP:/.test(match[1])) return match[1]
  return (fallback || 'general').slice(0, 20)
}

const flush = async () => {
  if (flushing || buffer.length === 0) return
  flushing = true
  const batch = buffer
  buffer = []
  try {
    const { default: AppLogRepository } = await import('@/repository/AppLogRepository')
    const repo = new AppLogRepository()
    await repo.bulkWrite(batch)
  } catch (e: any) {
    // 写入失败：塞回队首等下轮重试；队列超限丢最旧
    buffer = [...batch.slice(-QUEUE_LIMIT), ...buffer].slice(-QUEUE_LIMIT)
    if (!warnedOnce) {
      warnedOnce = true
      // eslint-disable-next-line no-console
      console.error(`[dbAppender] app_log 写入失败（后续静默重试）: ${e?.message || e}`)
    }
  } finally {
    flushing = false
  }
}

const startTimer = () => {
  if (flushTimer) return
  flushTimer = setInterval(() => {
    void flush()
  }, FLUSH_INTERVAL_MS)
  // 不阻止进程退出
  if (typeof flushTimer.unref === 'function') flushTimer.unref()
}

// 注意：ts-node CJS 环境下 log4js 通过 require 加载本模块，
// 必须使用具名导出 configure（export default 编译后挂在 exports.default 上，log4js 取不到）
export const configure = (config: any, layouts: any) => {
  const layout = layouts.messagePassThroughLayout
  return (logEvent: LoggingEvent) => {
    if (isDbLogDisabled()) return
    const levelStr = logEvent.level.levelStr.toLowerCase()
    // trace/debug 级不入库：高频遥测（逐 hit 缓存、逐条刮削进度、逐次 provider 搜索）
    // 在 enrich 批期一天 9w+ 行灌爆 app_log（2026-10-11 实测 78% 写入量），排查价值低；
    // 文件/控制台 appender 不受影响。要停灌某类高频日志：调用点降到 debug 即可
    if (levelStr === 'trace' || levelStr === 'debug') return
    const message = layout(logEvent)
    buffer.push({
      level: levelStr,
      category: extractCategory(String(message), logEvent.categoryName),
      message: String(message),
      context: null
    })
    // 队列超限丢最旧
    if (buffer.length > QUEUE_LIMIT) buffer = buffer.slice(-QUEUE_LIMIT)
    startTimer()
  }
}
