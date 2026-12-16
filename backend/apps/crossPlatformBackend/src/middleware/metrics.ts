/**
 * Prometheus 指标中间件
 * 统计 API 流量：请求总数 / 耗时直方图 / 状态码分布
 * 注意：本中间件挂在 jwtMiddleware 之后、静态资源挂载之前，只统计 API 流量
 * （/upload /video /admin 等静态请求不经过它、不刷计数——实施方案已注明可接受）
 *
 * 基数防护：route label 强制使用路由模板（ctx._matchedRoute，如 /share/detail/:id），
 * 未匹配路由统一记 unmatched，防止动态 id 请求把指标基数打爆
 */
import type { Context, Next } from 'koa'
import { Counter, Histogram, Registry, collectDefaultMetrics } from 'prom-client'

/** 独立 Registry：与业务指标隔离，导出给 /api/metrics 控制器渲染 */
export const metricsRegistry = new Registry()

// 默认进程指标（CPU / 内存 / 事件循环延迟 / GC 等）
collectDefaultMetrics({ register: metricsRegistry })

/** HTTP 请求耗时直方图（秒），labels: method / route / code */
export const httpRequestDurationSeconds = new Histogram({
  name: 'http_request_duration_seconds',
  help: 'HTTP 请求耗时直方图（秒）',
  labelNames: ['method', 'route', 'code'],
  registers: [metricsRegistry]
})

/** HTTP 请求总数计数器，labels: method / route / code */
export const httpRequestsTotal = new Counter({
  name: 'http_requests_total',
  help: 'HTTP 请求总数',
  labelNames: ['method', 'route', 'code'],
  registers: [metricsRegistry]
})

/**
 * 指标中间件：每次请求仅计一次（recorded 标记去重）
 * - 正常路径：await next() 完成后记录（此时 ctx.status 已确定）
 * - 异常路径：不在抛错瞬间抢记（最终状态码未定），交给 'finish' 兜底
 *   ——onError 写完响应后触发 finish，可取到最终 status（异常响应也计入）
 */
export const metricsMiddleware = async (ctx: Context, next: Next) => {
  const startTime = process.hrtime.bigint()
  let recorded = false
  const record = () => {
    if (recorded) return
    recorded = true
    // 必须用路由模板（_matchedRoute），动态 id 请求（如 /api/share/detail/123）只记模板路由
    const route = (ctx as any)._matchedRoute || 'unmatched'
    const durationSeconds = Number(process.hrtime.bigint() - startTime) / 1e9
    const method = ctx.method || 'UNKNOWN'
    const code = String(ctx.status || 0)
    httpRequestDurationSeconds.labels(method, route, code).observe(durationSeconds)
    httpRequestsTotal.labels(method, route, code).inc()
  }
  // 响应结束兜底：正常与异常响应最终都会触发（onError 写完响应后 status 终值确定），recorded 标记去重
  ctx.res.on('finish', record)
  try {
    await next()
    // 正常路径：next 完成即记录（此时 ctx.status 已确定）
    record()
  } catch (err) {
    // 异常路径：抛错瞬间最终状态码未定（onError 尚未写入），
    // 不在此抢记，交给 'finish' 兜底——onError 写完响应后触发，可取到最终 status
    throw err
  }
}
