/**
 * httpClient - 外部 HTTP JSON 调用统一弹性层（商业化技术升级步骤 4，2026-11-06）
 *
 * 定位（.docs/11-06/后端Node商业化技术升级实施方案.md §步骤4）：MetaProvider 各来源的
 * 裸 fetch 收敛到此（唯一新增依赖消费点），统一提供——
 * - undici 显式连接池（Agent 8 连接 + keep-alive），复用 TCP 连接降低握手开销；
 * - 统一超时（AbortSignal.timeout，默认 8s，可按调用点覆写）；
 * - 指数退避重试（p-retry：retries 2 / factor 2，仅网络错误 / 5xx / 429 重试，4xx 不重试）；
 * - 按 host 熔断（opossum：错误率 50% / resetTimeout 30s / 统计窗口 10s；open 秒抛 BreakerOpenError）。
 *
 * 设计约束：
 * - 豆瓣/googlebooks 的手写 breakerUntil 进程级熔断语义不同（熔整个 suggest 域），保留在各自
 *   provider 内，与本模块按 host 熔断叠加共存；
 * - fetchImpl 注入点供单测 stub（全程不触外网）；注入时不携带 undici 专属 dispatcher；
 * - 不依赖 @/ 别名与日志配置，保证测试可独立加载。
 */
import { Agent, fetch as undiciFetch } from 'undici'
import pRetry from 'p-retry'
import CircuitBreaker from 'opossum'

/** 默认请求超时（未传 timeoutMs 时生效；与熔断器超时基线一致） */
const DEFAULT_TIMEOUT_MS = 8000
/** undici Agent 连接池上限（外部源并发峰值受 p-limit 约束，8 连接够用且不占满句柄） */
const AGENT_CONNECTIONS = 8

/** undici Agent：显式连接池 + keep-alive（进程级单例，模块加载即建，惰性建连） */
const agent = new Agent({
  connections: AGENT_CONNECTIONS,
  keepAliveTimeout: 10_000,
  keepAliveMaxTimeout: 60_000
})

/** 熔断统计窗口内最少请求数：低于该量不熔断（opossum 默认 0 = 1 次失败即 open，过于敏感） */
const BREAKER_VOLUME_THRESHOLD = 5

/** 非 JSON HTTP 响应错误（含状态码与 body 片段；4xx 不触发重试，由重试判定消费） */
export class HttpJsonStatusError extends Error {
  readonly status: number
  constructor(status: number, bodyText: string) {
    super(`HTTP ${status}${bodyText ? `: ${bodyText}` : ''}`)
    this.name = 'HttpJsonStatusError'
    this.status = status
  }
}

/**
 * 传输层错误（连接失败/超时/DNS 等）统一包装。
 * 关键：p-retry v4 对 `TypeError` 一律不重试（内置网络错误清单只认浏览器系文案，
 * 不含 Node/undici 的 "fetch failed"）——真实网络失败恰是 TypeError，直接透传会静默丢重试。
 * 故在 fetch 调用层转为普通 Error 子类（消息原样保留，provider 侧 catch 语义不变）。
 */
export class HttpTransportError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'HttpTransportError'
  }
}

/** 熔断器处于 open 态时的快速失败错误（不再打上游，调用方按来源降级处理） */
export class BreakerOpenError extends Error {
  readonly breakerKey: string
  constructor(breakerKey: string) {
    super(`上游熔断器已打开（${breakerKey}），请求被短路`)
    this.name = 'BreakerOpenError'
    this.breakerKey = breakerKey
  }
}

export interface HttpJsonOptions {
  /** HTTP 方法，默认 GET */
  method?: string
  /** 请求头（各 provider 的 UA/Referer/签名头原样透传） */
  headers?: Record<string, string>
  /** 请求体（anilist/bangumi 的 POST JSON 字符串） */
  body?: string
  /** 超时毫秒数，默认 8000 */
  timeoutMs?: number
  /** fetch 实现（单测 stub 注入；生产不传走 undici fetch + 连接池） */
  fetchImpl?: typeof fetch
  /** 熔断器分组键，默认取 URL host */
  breakerKey?: string
  /** 重试参数覆写（生产不传：retries 2 / factor 2 / minTimeout 1000；单测提速用） */
  retry?: { retries?: number; minTimeout?: number; factor?: number }
}

/** 按 breakerKey 复用熔断器（host 级隔离；timeout 取首个调用点的 timeoutMs） */
const breakers = new Map<string, CircuitBreaker>()

function getBreaker(key: string, timeoutMs: number): CircuitBreaker {
  let breaker = breakers.get(key)
  if (!breaker) {
    breaker = new CircuitBreaker(
      // action 直接透传执行本次传输（fire 时传入），失败/超时计入统计
      async (task: () => Promise<unknown>) => task(),
      {
        timeout: timeoutMs,
        errorThresholdPercentage: 50,
        resetTimeout: 30_000,
        rollingCountTimeout: 10_000,
        volumeThreshold: BREAKER_VOLUME_THRESHOLD
      }
    )
    breakers.set(key, breaker)
  }
  return breaker
}

/** 清空全部熔断器（测试隔离用；生产进程内不必调用） */
export function resetBreakers(): void {
  for (const breaker of breakers.values()) breaker.shutdown()
  breakers.clear()
}

/**
 * JSON API 统一调用入口：连接池 + 超时 + 重试 + 熔断
 *
 * 返回解析后的 JSON；非 2xx 抛 HttpJsonStatusError（含状态码/body 片段）；
 * 网络层错误原样抛出（消息含 fetch failed / 超时等）——各 provider 的既有 catch 兼容。
 */
export async function httpJson<T = any>(url: string, opts: HttpJsonOptions = {}): Promise<T> {
  const breakerKey = opts.breakerKey ?? new URL(url).host
  const timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const fetchImpl = opts.fetchImpl ?? (undiciFetch as unknown as typeof fetch)

  const init = {
    method: opts.method ?? 'GET',
    headers: opts.headers,
    body: opts.body,
    // undici 专属参数：显式走连接池（注入 stub 时不带，保持 RequestInit 语义纯净）
    dispatcher: opts.fetchImpl ? undefined : agent
  }

  /** 单次传输尝试：非 2xx → HttpJsonStatusError；2xx → 解析 JSON；网络层错误 → 可重试的 HttpTransportError */
  const doOnce = async (): Promise<T> => {
    // 信号必须每次尝试独立创建（2026-11-06 审查修复）：若复用同一 AbortSignal.timeout，
    // 重试将共享同一倒计时——首次尝试耗满超时后，重试瞬间过期失败，超时类重试形同虚设
    const attemptInit = { ...init, signal: AbortSignal.timeout(timeoutMs) } as RequestInit
    let res: Response
    try {
      res = await fetchImpl(url, attemptInit)
    } catch (e) {
      // TypeError（含 undici "fetch failed"）会被 p-retry v4 判为不可重试——统一转包装类保住重试语义
      throw new HttpTransportError(e instanceof Error ? e.message : String(e))
    }
    if (!res.ok) {
      let bodyText = ''
      try {
        bodyText = (await res.text()).slice(0, 200)
      } catch {
        // body 读取失败不影响状态码错误本身
      }
      throw new HttpJsonStatusError(res.status, bodyText)
    }
    return res.json() as Promise<T>
  }

  /** 熔断器包裹单次传输；open 态秒抛 BreakerOpenError（EOPENBREAKER → 统一错误类型） */
  const fireWithBreaker = (): Promise<T> =>
    getBreaker(breakerKey, timeoutMs)
      .fire(doOnce)
      .catch((e: unknown) => {
        if (e && typeof e === 'object' && (e as { code?: string }).code === 'EOPENBREAKER') {
          throw new BreakerOpenError(breakerKey)
        }
        throw e
      })

  return pRetry(fireWithBreaker, {
    retries: opts.retry?.retries ?? 2,
    factor: opts.retry?.factor ?? 2,
    minTimeout: opts.retry?.minTimeout ?? 1000,
    onFailedAttempt: (err) => {
      // 4xx（鉴权/参数/不存在）重试无意义，立即中止并以原错误拒绝；429 限流除外（重试）
      if (err instanceof HttpJsonStatusError && err.status < 500 && err.status !== 429) throw err
      // 熔断已 open：重试同样被短路，直接快速失败
      if (err instanceof BreakerOpenError) throw err
    }
  })
}
