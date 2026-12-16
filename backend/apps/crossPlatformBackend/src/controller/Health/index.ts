import { routeConfig } from 'koa-swagger-decorator'
import { Context } from 'koa'

/**
 * 服务健康探活控制器
 * 无需鉴权（探活由 LB / k8s / 监控触发），返回最轻量存活证据。
 */
class Health {
  /**
   * 健康探活：返回进程 uptime + 时间戳
   */
  @routeConfig({
    method: 'get',
    path: '/health',
    summary: '健康探活',
    tags: ['系统']
  })
  async getHealth(ctx: Context) {
    ctx.body = {
      status: 'ok',
      uptime: Math.round(process.uptime()),
      timestamp: Date.now()
    }
  }

  /**
   * 健康探活：HEAD 形态（k8s readinessProbe / Cloudflare 探活常用）
   */
  @routeConfig({
    method: 'head',
    path: '/health',
    summary: '健康探活（HEAD）',
    tags: ['系统']
  })
  async headHealth(ctx: Context) {
    ctx.status = 200
  }
}

export { Health }
