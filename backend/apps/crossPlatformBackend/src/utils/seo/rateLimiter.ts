/**
 * SEO 推送引擎速率限制器（基于令牌桶算法）
 *
 * 特性：
 * - 每个搜索引擎引擎一个独立令牌桶
 * - 容量(capacity) 控制最大突发请求数
 * - 补充速率(refillRate) 控制稳态 QPS
 * - acquireSlot 返回 Promise，等待直到有空槽
 *
 * 实现说明：
 * - 不依赖 lru-cache，使用原生 Map（包内未安装 lru-cache）
 * - 通过 setTimeout 自旋等待，不阻塞事件循环
 */

// 单个令牌桶配置
export interface BucketConfig {
  /** 桶容量（最大突发请求数） */
  capacity: number
  /** 每秒补充令牌数（稳态 QPS） */
  refillRate: number
}

// 引擎配置表：每个搜索引擎的速率限制
export const ENGINE_CONFIGS: Record<string, BucketConfig> = {
  // Bing Webmaster API：约 1 QPS，桶容量 5 允许小突发
  bing: { capacity: 5, refillRate: 1 },
  // IndexNow：10 QPS 建议值
  indexnow: { capacity: 10, refillRate: 10 },
  // Yandex Webmaster API：约 1 QPS
  yandex: { capacity: 5, refillRate: 1 },
  // Google sitemap ping：不主动推，等 sitemap 触发，0.1 QPS（即 10 秒 1 次）
  google_sitemap: { capacity: 1, refillRate: 0.1 },
  // 百度普通收录 API：站点级日配额制，无公开 QPS 约束；保守 1 QPS（2026-11-13 补齐——
  // 缺此项时 acquireSlot('baidu') 直接 reject，引擎恒 fail）
  baidu: { capacity: 5, refillRate: 1 },
}

// 单个令牌桶状态
interface Bucket {
  /** 当前可用令牌数 */
  tokens: number
  /** 上次补充时间戳（毫秒） */
  lastRefillAt: number
}

// 所有引擎的桶状态（按引擎名隔离）
const buckets: Map<string, Bucket> = new Map()

// 等待队列：每个引擎维护一个等待 Promise 链
const waitQueues: Map<string, Promise<void>> = new Map()

/**
 * 获取或初始化某个引擎的令牌桶
 */
function getBucket(engine: string): Bucket {
  let bucket = buckets.get(engine)
  if (!bucket) {
    bucket = { tokens: 0, lastRefillAt: Date.now() }
    buckets.set(engine, bucket)
  }
  return bucket
}

/**
 * 按补充速率补充令牌（按经过的时间累计）
 */
function refillBucket(bucket: Bucket, config: BucketConfig): void {
  const now = Date.now()
  const elapsed = (now - bucket.lastRefillAt) / 1000
  if (elapsed <= 0) return
  const refilled = elapsed * config.refillRate
  bucket.tokens = Math.min(config.capacity, bucket.tokens + refilled)
  bucket.lastRefillAt = now
}

/**
 * 尝试立即获取一个令牌（不等待）
 * @returns true 表示成功，false 表示当前没有可用令牌
 */
function tryAcquire(engine: string): boolean {
  const config = ENGINE_CONFIGS[engine]
  if (!config) {
    throw new Error(`[rateLimiter] unknown engine: ${engine}`)
  }
  const bucket = getBucket(engine)
  refillBucket(bucket, config)
  if (bucket.tokens >= 1) {
    bucket.tokens -= 1
    return true
  }
  return false
}

/**
 * 获取该引擎需要等待的毫秒数（直到有 1 个令牌）
 */
function getWaitMs(engine: string): number {
  const config = ENGINE_CONFIGS[engine]
  const bucket = getBucket(engine)
  refillBucket(bucket, config)
  if (bucket.tokens >= 1) return 0
  // 还差 (1 - tokens) 个令牌
  const need = 1 - bucket.tokens
  return Math.ceil((need / config.refillRate) * 1000)
}

/**
 * 等待直到该引擎有空槽（异步阻塞获取令牌）
 *
 * 使用串行 Promise 队列保证顺序处理，避免并发竞争。
 *
 * @param engine 引擎名（必须是 ENGINE_CONFIGS 中存在的 key）
 * @returns 等待令牌成功后的 Promise<void>
 */
export function acquireSlot(engine: string): Promise<void> {
  const config = ENGINE_CONFIGS[engine]
  if (!config) {
    return Promise.reject(new Error(`[rateLimiter] unknown engine: ${engine}`))
  }

  // 链入该引擎的等待队列，串行执行避免并发竞态
  const prev = waitQueues.get(engine) ?? Promise.resolve()
  const next = prev.then(async () => {
    // 自旋等待直到拿到令牌
    for (;;) {
      if (tryAcquire(engine)) return
      const waitMs = getWaitMs(engine)
      // 加一点抖动，避免多个调用同时唤醒造成惊群
      const jitter = Math.floor(Math.random() * 50)
      await new Promise((resolve) => setTimeout(resolve, waitMs + jitter))
    }
  })

  // 即使出错也不影响后续请求，记录错误但让链继续
  waitQueues.set(
    engine,
    next.catch(() => undefined),
  )
  return next
}
