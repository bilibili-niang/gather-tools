import Redis from 'ioredis'
import { error, info } from '@/config/log4j'

/**
 * Redis 缓存层（可降级）—— 商业化技术升级步骤 7
 *
 * 降级纪律（文档 §1 决策 4/5，最高优先级约束）：
 * - 未配置 REDIS_URL：不建任何连接，缓存/限流全链路走内存 TTL 兜底；
 * - 连接失败/运行期异常：吞掉异常 + 仅记一条 error 日志，回退内存/loader，业务请求绝不失败；
 * - 生产配置 REDIS_URL 后自动升级：缓存走 GET/SETEX，限流走 RateLimiterRedis（见 middleware/rateLimit）。
 */

/** Redis 连接地址（可选）；为空时全链路内存兜底 */
const REDIS_URL = process.env.REDIS_URL || ''

/** 缓存/限流共享的单例客户端（仅 REDIS_URL 存在时创建） */
let client: Redis | null = null

/** 连接失败只记一条 error 日志，避免 ioredis 重连风暴刷屏 */
let connectErrorLogged = false

/**
 * 获取 Redis 单例（缓存/限流共享）
 *
 * - 仅 REDIS_URL 存在才建连接（lazyConnect：由本函数显式 connect，构造时不阻塞进程启动）；
 * - enableOfflineQueue: false → 未就绪时命令立即失败（快速失败 → 上层吞异常降级内存），不排队拖慢请求；
 * - maxRetriesPerRequest: 2 → 单命令最多重试 2 次；
 * - 连接失败 error() 一条日志后整体降级内存模式，进程照常启动。
 */
export function getRedis(): Redis | null {
  // 未配置 REDIS_URL：直接内存兜底，不建连接
  if (!REDIS_URL) return null

  if (client) return client

  client = new Redis(REDIS_URL, {
    lazyConnect: true, // 不在构造时自动连接，由下方显式 connect() 接管失败降级
    enableOfflineQueue: false, // 未就绪时命令直接抛错（快速失败），不进离线队列
    maxRetriesPerRequest: 2
  })

  // ioredis 约定必须监听 error 事件（否则抛未捕获异常）；这里只记一条，其余静默降级
  client.on('error', (err) => {
    if (!connectErrorLogged) {
      connectErrorLogged = true
      error('[Redis] 连接异常，缓存/限流已降级为内存模式', err as Error)
    }
  })
  client.on('ready', () => {
    info('[Redis] 连接就绪，缓存/限流已升级为 Redis 模式')
  })

  // 显式连接：失败静默降级（仅一条 error 日志），不阻塞进程启动
  client.connect().catch((err) => {
    if (!connectErrorLogged) {
      connectErrorLogged = true
      error('[Redis] 首次连接失败，已降级为内存模式', err as Error)
    }
  })

  return client
}

/**
 * Redis 是否就绪（仅 status === 'ready' 时上层才使用 Redis 命令）
 */
export function isRedisReady(): boolean {
  return client !== null && client.status === 'ready'
}

/**
 * 为 BullMQ 创建独立连接（Queue 与 Worker 各自独占连接）。
 *
 * 注意：BullMQ 强制要求 maxRetriesPerRequest: null（与共享客户端的 2 冲突），
 * 且后台任务希望离线排队（enableOfflineQueue 默认 true），因此不复用 getRedis() 单例。
 * 无 REDIS_URL 返回 null（调用方据此将整模块标记 disabled）。
 */
export function createBullMQConnection(): Redis | null {
  if (!REDIS_URL) return null

  const conn = new Redis(REDIS_URL, { maxRetriesPerRequest: null })
  // BullMQ 场景连接异常只记日志；所有队列调用均有 try/catch 同步回退，不影响业务请求
  conn.on('error', (err) => {
    if (!connectErrorLogged) {
      connectErrorLogged = true
      error('[Redis][BullMQ] 连接异常，队列将降级为同步回退模式', err as Error)
    }
  })
  return conn
}

/**
 * 内存兜底 TTL 存储：Map<key, { value, expireAt }>
 * value 与 Redis 模式一致存 JSON 字符串，两种模式语义完全一致
 */
interface MemoryEntry {
  value: string
  /** 过期时间戳（毫秒）；0 表示不过期 */
  expireAt: number
}

const memoryStore = new Map<string, MemoryEntry>()

/** 内存条目上限：超过后触发一次过期清扫，防止长期运行内存无界增长 */
const MEMORY_STORE_MAX = 5000

/** 读取内存条目（懒过期：读到过期条目顺带删除） */
function memGet(key: string): string | null {
  const hit = memoryStore.get(key)
  if (!hit) return null
  if (hit.expireAt > 0 && hit.expireAt <= Date.now()) {
    memoryStore.delete(key)
    return null
  }
  return hit.value
}

/** 写入内存条目 */
function memSet(key: string, value: string, ttlSec: number): void {
  memoryStore.set(key, {
    value,
    expireAt: ttlSec > 0 ? Date.now() + ttlSec * 1000 : 0
  })

  // 简易防膨胀：条目数超限时清扫一次过期条目
  if (memoryStore.size > MEMORY_STORE_MAX) {
    const now = Date.now()
    for (const [k, entry] of memoryStore.entries()) {
      if (entry.expireAt > 0 && entry.expireAt <= now) memoryStore.delete(k)
    }
  }
}

/**
 * 读缓存：Redis 就绪优先 GET，任何异常吞掉降级内存；都未命中返回 null
 */
export async function cacheGet<T>(key: string): Promise<T | null> {
  // 1) Redis 模式（仅就绪时使用；异常吞掉走内存）
  if (isRedisReady()) {
    try {
      const raw = await getRedis()!.get(key)
      if (raw !== null) return JSON.parse(raw) as T
    } catch {
      // Redis 读失败/值损坏：静默降级内存
    }
  }

  // 2) 内存兜底
  const raw = memGet(key)
  if (raw === null) return null
  try {
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

/**
 * 写缓存：内存兜底始终写（双写），Redis 就绪时补一笔 SETEX；任何异常吞掉
 */
export async function cacheSet(key: string, value: unknown, ttlSec: number): Promise<void> {
  const raw = JSON.stringify(value)
  // undefined 序列化无意义（如 loader 返回 void），直接跳过
  if (typeof raw !== 'string') return

  // 1) 内存兜底（写失败也不影响主流程）
  try {
    memSet(key, raw, ttlSec)
  } catch {
    // ignore
  }

  // 2) Redis 模式（仅就绪时使用；异常吞掉）
  if (isRedisReady()) {
    try {
      await getRedis()!.setex(key, Math.max(1, Math.ceil(ttlSec)), raw)
    } catch {
      // Redis 写失败：静默降级（内存已写入）
    }
  }
}

/**
 * 缓存包装：命中返回缓存，未命中调 loader 并回填。
 * 任何缓存层异常都不会让 loader 的结果丢失——业务只感知 loader 语义。
 *
 * @param key 缓存键（约定 `c:<域>:<标识>`，如 `c:nav:active:home`）
 * @param ttlSec 过期秒数
 * @param loader 未命中时的数据加载函数
 */
export async function cacheWrap<T>(key: string, ttlSec: number, loader: () => Promise<T> | T): Promise<T> {
  // 未命中/读异常 → cacheGet 返回 null → 走 loader
  const cached = await cacheGet<T>(key)
  if (cached !== null) return cached

  // loader 异常直接透传给业务（缓存层不做二次包装）
  const fresh = await loader()

  // 回填失败不影响本次业务结果
  try {
    await cacheSet(key, fresh, ttlSec)
  } catch {
    // ignore
  }
  return fresh
}

/**
 * 关停 Redis（供关停钩子与测试使用）
 */
export async function closeRedis(): Promise<void> {
  if (!client) return
  const conn = client
  client = null
  try {
    await conn.quit()
    info('[Redis] 连接已关闭')
  } catch {
    // quit 失败（如未连接）：强制断开
    conn.disconnect()
  }
}

// 关停钩子：模块内 process.once 自注册（quit），不改 main.ts。
// main.ts 自身的 shutdown 以 process.exit(0) 收尾，两者共存无冲突；
// 测试环境跳过注册，避免干扰 CLI 的 SIGINT 默认退出行为。
if (process.env.NODE_ENV !== 'test') {
  process.once('SIGTERM', () => {
    void closeRedis()
  })
  process.once('SIGINT', () => {
    void closeRedis()
  })
}
