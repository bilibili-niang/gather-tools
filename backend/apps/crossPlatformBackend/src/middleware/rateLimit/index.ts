import { Context, Next } from 'koa'
import { RateLimiterMemory, RateLimiterRedis } from 'rate-limiter-flexible'
import { ctxBody, ResponseCode } from '@/utils'
import { error, info } from '@/config/log4j'
import { getRedis } from '@/config/redis'

/**
 * 注册接口频率限制配置
 */
interface RateLimitConfig {
  /** 时间窗口（毫秒） */
  windowMs: number
  /** 窗口内最大请求次数 */
  max: number
  /** 触发限制时的提示消息 */
  message: string
}

const DEFAULT_CONFIG: RateLimitConfig = {
  windowMs: 60 * 1000, // 1 分钟
  max: 5,              // 最多 5 次注册
  message: '注册过于频繁，请 1 分钟后再试',
}

/**
 * 按配置确定性生成 keyPrefix。
 * 不同 max/window 的限流器在 Redis 中天然隔离键，避免多调用点
 * （注册接口、投诉接口）在同一 Redis key 上计数互串
 */
function buildKeyPrefix(config: RateLimitConfig): string {
  return `rl:${config.windowMs}:${config.max}`
}

/**
 * 创建限流器（商业化技术升级步骤 8）：
 * - 配置了 REDIS_URL：RateLimiterRedis（分布式多实例共享计数）+ RateLimiterMemory 保险限流器；
 *   Redis 未就绪/异常/超时时，rate-limiter-flexible 库内置机制自动降级到保险内存限流器，业务无感；
 * - 未配置 REDIS_URL：直接只建内存限流器。
 * 删除了旧实现的手写 recordMap/cleanupTimer（重启失忆 + 多实例不共享）。
 */
function createLimiter(config: RateLimitConfig): RateLimiterMemory | RateLimiterRedis {
  // duration 单位为秒（rate-limiter-flexible 约定），支持小数（极短窗口测试用）
  const commonOptions = {
    keyPrefix: buildKeyPrefix(config),
    points: config.max,
    duration: config.windowMs / 1000,
    // 不做匀速排队：保持「窗口内第 max+1 次立即 429」的既有对外契约
    execEvenly: false
  }

  const insuranceLimiter = new RateLimiterMemory(commonOptions)
  const redisClient = getRedis()

  if (redisClient) {
    return new RateLimiterRedis({
      ...commonOptions,
      storeClient: redisClient,
      insuranceLimiter
    })
  }
  return insuranceLimiter
}

/**
 * 频率限制中间件
 * @param customConfig 可选的覆盖配置
 *
 * 对外契约与旧实现完全一致（调用点零改动）：
 * - export function registerRateLimit(customConfig?: Partial<RateLimitConfig>)
 * - 429 响应：ctxBody({ success:false, code:429, msg, data:{ retryAfter } }) + Retry-After 头
 *
 * @example
 * // 应用到注册接口
 * @middlewares([registerRateLimit()])
 * async register(ctx) { ... }
 */
export function registerRateLimit(customConfig?: Partial<RateLimitConfig>) {
  const config: RateLimitConfig = { ...DEFAULT_CONFIG, ...customConfig }

  // 按配置实例化限流器（同一配置共享同一计数桶）
  const limiter = createLimiter(config)

  return async (ctx: Context, next: Next) => {
    const ip = ctx.ip || ctx.request.ip || 'unknown'

    try {
      await limiter.consume(ip)

      info(`[RateLimit] IP=${ip} 请求通过（限流 ${config.max} 次 / ${Math.round(config.windowMs / 1000)}s）`)

      await next()
    } catch (rej) {
      const msBeforeNext = (rej as { msBeforeNext?: number })?.msBeforeNext

      if (typeof msBeforeNext === 'number') {
        // 命中限流：429 响应契约与旧实现逐字段一致
        const retryAfter = Math.ceil(msBeforeNext / 1000)

        info(`[RateLimit] IP=${ip} 频率超限，已拦截（下次可重试于 ${retryAfter}s 后）`)

        ctx.status = 429
        ctx.set('Retry-After', String(Math.max(1, retryAfter)))
        ctx.body = ctxBody({
          success: false,
          code: ResponseCode.TOO_MANY_REQUESTS,
          msg: config.message,
          data: { retryAfter },
        })
        return
      }

      // 限流器自身异常（Redis 故障且内存保险限流也异常等极端场景）：
      // 降级纪律——放行业务请求，绝不因限流基础设施故障拒绝服务
      error(`[RateLimit] IP=${ip} 限流器异常，已降级放行`, rej as Error)
      await next()
    }
  }
}
