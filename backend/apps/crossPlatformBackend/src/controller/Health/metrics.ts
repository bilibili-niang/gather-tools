import { Context } from 'koa'
import { routeConfig } from 'koa-swagger-decorator'
import { ctxBody, ResponseCode } from '@/utils'
import { metricsRegistry } from '@/middleware/metrics'

/** loopback 白名单：未配置 METRICS_TOKEN 时仅放行本机访问（::ffff:127.0.0.1 为 IPv4-mapped 形态） */
const LOOPBACK_IPS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])

/**
 * Prometheus 指标控制器
 * 鉴权逻辑内联：
 * - 已配置 METRICS_TOKEN：要求 Authorization: Bearer <token>（生产 Cloudflare Tunnel 场景）
 * - 未配置：仅放行 loopback（127.0.0.1 / ::1），远程一律 403
 */
class MetricsController {
  /**
   * 暴露 Prometheus 抓取端点
   */
  @routeConfig({
    method: 'get',
    path: '/metrics',
    summary: 'Prometheus 指标（需 Bearer METRICS_TOKEN 或本机访问）',
    tags: ['系统']
  })
  async getMetrics(ctx: Context) {
    const token = process.env.METRICS_TOKEN
    const authorized = token
      ? ctx.get('authorization') === `Bearer ${token}`
      : LOOPBACK_IPS.has(ctx.ip)
    if (!authorized) {
      ctx.status = ResponseCode.FORBIDDEN
      ctx.body = ctxBody({ code: ResponseCode.FORBIDDEN, success: false, msg: '无权访问指标端点', data: null })
      return
    }
    ctx.set('Content-Type', metricsRegistry.contentType)
    ctx.body = await metricsRegistry.metrics()
  }
}

export { MetricsController }
