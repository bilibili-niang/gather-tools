/**
 * 指数退避重试工具
 *
 * 用途：包装一个可能失败的异步函数，按指数退避策略自动重试
 *
 * 退避算法：
 * - 第 n 次重试的延迟 = initialDelayMs * factor^(n-1)
 * - 上限为 maxDelayMs
 * - 加随机抖动防止雪崩（thundering herd）
 *
 * 错误处理：
 * - 成功时直接返回结果
 * - 失败时如可重试则按指数退避等待后重试
 * - 用尽所有重试后抛出最后一次的错误
 */

export interface RetryOptions {
  /** 最大重试次数（不含首次执行），默认 3 */
  maxRetries?: number
  /** 初始延迟（毫秒），默认 1000 */
  initialDelayMs?: number
  /** 最大延迟（毫秒），默认 16000 */
  maxDelayMs?: number
  /** 退避因子（每次 delay 乘以这个数），默认 4 */
  factor?: number
  /** 自定义判断函数：传入 error，返回 true 表示应重试。默认所有错误都重试 */
  shouldRetry?: (err: unknown) => boolean
  /** 自定义日志回调（用于记录重试事件） */
  onRetry?: (attempt: number, err: unknown, delayMs: number) => void
}

/**
 * 默认延迟函数：initialDelay * factor^(attempt - 1)，上限 maxDelay
 */
function calcDelay(attempt: number, opts: Required<Pick<RetryOptions, 'initialDelayMs' | 'maxDelayMs' | 'factor'>>): number {
  const base = opts.initialDelayMs * Math.pow(opts.factor, attempt - 1)
  return Math.min(opts.maxDelayMs, base)
}

/**
 * 异步睡眠
 */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * 用指数退避重试包装一个异步函数
 *
 * @example
 * ```ts
 * const result = await withRetry(() => pushToBing(key, site, urls), {
 *   maxRetries: 3,
 *   initialDelayMs: 1000,
 * })
 * ```
 *
 * @param fn 要执行的异步函数
 * @param options 重试配置
 * @returns 函数的返回值
 * @throws 抛出来最后一次的错误（如果用尽重试次数）
 */
export async function withRetry<T>(fn: () => Promise<T>, options?: RetryOptions): Promise<T> {
  const maxRetries = options?.maxRetries ?? 3
  const initialDelayMs = options?.initialDelayMs ?? 1000
  const maxDelayMs = options?.maxDelayMs ?? 16000
  const factor = options?.factor ?? 4
  const shouldRetry = options?.shouldRetry ?? (() => true)
  const onRetry = options?.onRetry

  let lastError: unknown
  // 总尝试次数 = 首次 + 重试次数
  const totalAttempts = maxRetries + 1
  for (let attempt = 1; attempt <= totalAttempts; attempt++) {
    try {
      return await fn()
    } catch (err) {
      lastError = err
      // 最后一次尝试失败直接抛
      if (attempt >= totalAttempts) break
      // 自定义判断是否重试
      if (!shouldRetry(err)) {
        throw err
      }
      const delay = calcDelay(attempt, { initialDelayMs, maxDelayMs, factor })
      // 加 ±30% 抖动防止雪崩
      const jitter = Math.floor(Math.random() * delay * 0.3)
      const finalDelay = delay + jitter
      if (onRetry) {
        try {
          onRetry(attempt, err, finalDelay)
        } catch {
          // 忽略 onRetry 自身的错误，不影响重试主流程
        }
      }
      await sleep(finalDelay)
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError))
}
