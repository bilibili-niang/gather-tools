import { Context, Next } from 'koa'
import { trace } from '@/config/log4j'
import { warnThrottled } from '@/utils/logThrottle'

/** 超时阈值：慢请求额外 warn 落 app_log（trace 仅控制台，全级别日志双写 DB） */
const SLOW_REQUEST_MS = 1000
/** 慢请求 warn 节流窗口：同 IP+method+path 5 分钟只记首条——
 * 外部爬虫高频抓慢接口（sitemap 等）逐请求 warn 日刷 37 条（2026-11-18 实测），聚合后不丢首条证据 */
const SLOW_REQUEST_THROTTLE_MS = 5 * 60 * 1000

export const loggerMiddleware = async (ctx: Context, next: Next) => {
  const start = Date.now()

  // 获取真实IP地址
  const ip = ctx.request.ip ||
    ctx.get('x-forwarded-for') ||
    ctx.get('x-real-ip') ||
    ctx.ip

  // 记录请求开始
  trace(`请求开始 - ${ctx.method} ${ctx.url}`, { ip })

  try {
    await next()

    // 记录请求完成和响应时间
    const ms = Date.now() - start
    trace(`请求结束 - ${ctx.method} ${ctx.url} - 状态码:${ctx.status} - 响应时间:${ms}ms`, { ip })
    if (ms > SLOW_REQUEST_MS) {
      warnThrottled(`slow:${ip}:${ctx.method}:${ctx.path}`, SLOW_REQUEST_THROTTLE_MS, `[慢请求] ${ctx.method} ${ctx.url} - 状态码:${ctx.status} - 响应时间:${ms}ms`)
    }
  } catch (error) {
    // 记录错误
    const ms = Date.now() - start
    trace(`请求错误 - ${ctx.method} ${ctx.url} - 状态码:${ctx.status} - 响应时间:${ms}ms - 错误信息:${error.message}`, { ip })
    if (ms > SLOW_REQUEST_MS) {
      warnThrottled(`slow:${ip}:${ctx.method}:${ctx.path}`, SLOW_REQUEST_THROTTLE_MS, `[慢请求] ${ctx.method} ${ctx.url} - 状态码:${ctx.status} - 响应时间:${ms}ms - 错误信息:${error.message}`)
    }
    throw error
  }
}
