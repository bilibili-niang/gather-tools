import * as log4js from 'log4js'
import path from 'path'
import { ensureDirSync } from '@behind/common'

// 唯一日志目录（含 main.ts 的崩溃兜底日志，经导出引用保持单一数据源）：
// 源码运行（tsx）落 <app>/src/logs，编译运行落 <app>/dist/src/logs
const logDirectory = path.join(path.resolve(__dirname, '../..'), 'src', 'logs')
ensureDirSync(logDirectory)

// 测试环境（backend/.test 的 tsx --test 用例，NODE_ENV=test）不挂任何文件/DB appender，
// 只走控制台——测试夹具的故意报错（db down / 任务体故意抛错 / 假 IP 203.0.113.x 等）
// 曾把 warn_error.log / cron.log 灌满噪音，生产排障时淹没真实错误
const isTestEnv = process.env.NODE_ENV === 'test'
const withFileAppenders = (names: string[]): string[] => (isTestEnv ? ['console'] : [...names, 'console'])

log4js.addLayout('customJson', () => {
  return (logEvent) => {
    const date = new Date(logEvent.startTime)
    const formattedDate = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}:${String(date.getSeconds()).padStart(2, '0')}.${String(date.getMilliseconds()).padStart(3, '0')}`
    return `[${formattedDate}] ${logEvent.data.join(' ')}`
  }
})

log4js.configure({
  appenders: {
    console: {
      type: 'console',
      layout: { type: 'customJson' }
    },
    // test 环境不注册文件/DB appender（categories 不会引用到，文件也不创建）
    ...(isTestEnv
      ? {}
      : {
          // mode 必须显式指定：log4js 6.x file appender 默认 0o600（file.js: config.mode = config.mode || 0o600），
          // 不受进程 umask 影响。生产 root 进程生成的日志仅属主可读，ubuntu 运维账号 SFTP 拉取报 Permission denied。
          // 统一 0o664：属主可写、组可读写、other 只读——既满足运维读取，又不引入 other 可写的安全开口。
          detailLog: {
            type: 'file',
            filename: path.join(logDirectory, 'detail.log'),
            layout: { type: 'customJson' },
            mode: 0o664,
            // 全部文件 appender 统一轮转上限：原仅 cronLog 配置，normal/detail 无限增长
            // （生产实测 10 天 detail 23MB + normal 13MB），容器长期不重启会持续膨胀
            maxLogSize: 20 * 1024 * 1024,
            backups: 3
          },
          normalLog: {
            type: 'file',
            filename: path.join(logDirectory, 'normal.log'),
            layout: { type: 'customJson' },
            mode: 0o664,
            maxLogSize: 20 * 1024 * 1024,
            backups: 3
          },
          warnErrorLog: {
            type: 'file',
            filename: path.join(logDirectory, 'warn_error.log'),
            layout: { type: 'customJson' },
            mode: 0o664,
            maxLogSize: 20 * 1024 * 1024,
            backups: 3
          },
          cronLog: {
            type: 'file',
            filename: path.join(logDirectory, 'cron.log'),
            layout: { type: 'customJson' },
            mode: 0o664,
            maxLogSize: 10 * 1024 * 1024, // 10MB 自动轮转
            backups: 5 // 保留 5 个历史文件
          },
          // 数据库 appender：info 及以上批量写入 app_log 表（trace/debug 仅文件/控制台——高频遥测不灌库）
          dbLog: {
            type: path.join(__dirname, './dbAppender')
          }
        })
  },
  categories: {
    // trace/debug 只落 detail.log 文件+控制台，不进 dbLog（2026-10-12 修配置漂移：
    // 原配置 trace/debug 也挂了 dbLog，与「高频遥测不灌库」注释相悖——降级日志照样灌库）
    trace: { appenders: withFileAppenders(['detailLog']), level: 'trace' },
    debug: { appenders: withFileAppenders(['detailLog']), level: 'debug' },
    info: { appenders: withFileAppenders(['normalLog', 'dbLog']), level: 'info' },
    warn: { appenders: withFileAppenders(['warnErrorLog', 'dbLog']), level: 'warn' },
    error: { appenders: withFileAppenders(['warnErrorLog', 'dbLog']), level: 'error' },
    fatal: { appenders: withFileAppenders(['warnErrorLog', 'dbLog']), level: 'fatal' },
    cron: { appenders: withFileAppenders(['cronLog', 'dbLog']), level: 'info' },
    detailOnly: { appenders: isTestEnv ? ['console'] : ['detailLog'], level: 'trace' },
    default: { appenders: ['console'], level: 'info' }
  }
})

const traceLogger = log4js.getLogger('trace')
const debugLogger = log4js.getLogger('debug')
const infoLogger = log4js.getLogger('info')
const warnLogger = log4js.getLogger('warn')
const errorLogger = log4js.getLogger('error')
const fatalLogger = log4js.getLogger('fatal')
const cronLogger = log4js.getLogger('cron')
const detailOnlyLogger = log4js.getLogger('detailOnly')

export interface LogContext {
  ip?: string
  method?: string
  path?: string
  statusCode?: number
  headers?: Record<string, unknown>
  payload?: unknown
  userAgent?: string
  [key: string]: unknown
}

const formatMessage = (message: string, context?: unknown): string => {
  if (context === undefined || context === null) return message
  // LogContext 形态：带有 ip 字段时，作为前缀
  if (typeof context === 'object' && 'ip' in context) {
    const ctx = context as { ip?: unknown }
    if (typeof ctx.ip === 'string' && ctx.ip) {
      return `[IP:${ctx.ip}] ${message}`
    }
    return message
  }
  // Error 对象：序列化 message、stack 以及可枚举属性（Sequelize 错误通常把 mysql2 原始报错放在 parent/original/sql/code/errno 上）
  if (context instanceof Error) {
    const lines: string[] = []
    if (context.message) lines.push(`message=${context.message}`)
    if (context.stack) lines.push(context.stack)
    try {
      const extras: string[] = []
      for (const key of Object.getOwnPropertyNames(context)) {
        if (key === 'message' || key === 'stack') continue
        const value = (context as unknown as Record<string, unknown>)[key]
        if (value instanceof Error) {
          extras.push(`${key}=${value.message || value.stack || String(value)}`)
        } else if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
          extras.push(`${key}=${value}`)
        } else if (value !== undefined && value !== null) {
          try {
            extras.push(`${key}=${JSON.stringify(value)}`)
          } catch {
            extras.push(`${key}=${String(value)}`)
          }
        }
      }
      if (extras.length) lines.push(extras.join(' '))
    } catch {
      // 序列化失败不影响主流程
    }
    return `${message} ${lines.join('\n')}`
  }
  // 其他对象：尝试 JSON 序列化
  if (typeof context === 'object') {
    try {
      return `${message} ${JSON.stringify(context)}`
    } catch {
      return `${message} ${String(context)}`
    }
  }
  // 原始类型
  return `${message} ${String(context)}`
}

export const ILLEGAL_ROUTE_WHITELIST: RegExp[] = [
  /^\/swagger(?:-|\/)?/i,
  /^\/docs?/i,
  /^\/favicon\.ico$/i,
  /^\/api\/health$/i,
  /^\/$/,
  /\.(?:html|css|js|png|jpg|jpeg|gif|svg|ico|txt|map|log)$/i
]

const trace = (e: string, context?: unknown) => {
  traceLogger.trace(formatMessage(e, context))
}

const debug = (e: string, context?: unknown) => {
  debugLogger.debug(formatMessage(e, context))
}

const info = (e: string, context?: unknown) => {
  infoLogger.info(formatMessage(e, context))
}

const warn = (e: string, context?: unknown) => {
  warnLogger.warn(formatMessage(e, context))
}

const error = (e: string, context?: unknown) => {
  errorLogger.error(formatMessage(e, context))
}

const fatal = (e: string, context?: unknown) => {
  fatalLogger.fatal(formatMessage(e, context))
}

/** 定时任务专用日志（输出到 cron.log） */
const cron = (e: string, context?: unknown) => {
  cronLogger.info(formatMessage(e, context))
}

export {
  trace,
  debug,
  info,
  warn,
  error,
  fatal,
  cron,
  detailOnlyLogger,
  logDirectory
}

export interface IllegalRequestLog {
  ip?: string
  method?: string
  path?: string
  statusCode?: number
  level?: 'trace' | 'debug' | 'info' | 'warn' | 'error' | 'fatal' | string
  reason?: string
  headers?: any
  payload?: any
  userAgent?: string
}

export const logIllegalRequest = async (payload: IllegalRequestLog) => {
  // LOG_DB=false：本地 dev 连远程库场景不写远程 illegal_request 表（2026-11-18 与 dbAppender 同口径）
  if (process.env.LOG_DB === 'false') return
  // 同 IP+path 10 分钟去重：扫描器批量探测不灌爆 illegal_request（2026-11-18 日志治理）
  const { shouldLog } = await import('@/utils/logThrottle')
  if (!shouldLog(`illegal:${payload.ip}:${payload.path}`, 10 * 60 * 1000)) return
  try {
    const { default: IllegalRequest } = await import('@/schema/illegalRequest')
    const record = {
      ip: payload.ip || '',
      method: payload.method || '',
      path: payload.path || '',
      statusCode: payload.statusCode ?? null,
      level: payload.level || 'warn',
      reason: payload.reason || '',
      headers: payload.headers ? JSON.stringify(payload.headers).slice(0, 2000) : null,
      payload: payload.payload ? JSON.stringify(payload.payload).slice(0, 4000) : null,
      userAgent: payload.userAgent || ''
    }
    await IllegalRequest.create(record as any)
  } catch (e: any) {
    // 写库失败降 console：error() 会再写 app_log——表异常时每条 404 放大成 2 行污染（2026-11-18 日志治理）
    // eslint-disable-next-line no-console
    console.error(`[logIllegalRequest] 写入失败（已节流，后续静默）: ${e?.message || e}`)
  }
}
