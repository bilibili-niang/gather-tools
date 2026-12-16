/**
 * Yandex Webmaster API 封装
 *
 * 官方文档：https://yandex.com/dev/webmaster/doc/
 *
 * 主要 Endpoint：
 * - POST https://api.webmaster.yandex.net/v4/user/{userId}/hosts/{hostId}/recrawl/queue
 *
 * 鉴权：OAuth 2.0，Header `Authorization: OAuth <token>`，需 webmaster:write 权限
 *
 * 重要：Yandex recrawl/queue 接口**一次只能提交一条 URL**（单条 body `{ url: string }`），
 * 因此 pushToYandex 内部必须串行循环逐条提交。
 */

const YANDEX_ENDPOINT_TEMPLATE =
  'https://api.webmaster.yandex.net/v4/user/{userId}/hosts/{hostId}/recrawl/queue'

/** 默认超时 */
const DEFAULT_TIMEOUT_MS = 30_000

/** 默认单条提交间隔（毫秒）：串行循环里加一点间隔，避免打爆 Yandex 配额 */
const DEFAULT_INTERVAL_MS = 1_100

/** User-Agent */
const USER_AGENT = 'superutils-seo/1.0'

/**
 * Yandex 推送结果
 */
export interface YandexPushResult {
  /** 成功提交的 URL 数 */
  success: number
  /** ok 别名（与 success 含义相同） */
  ok: number
  /** 失败的 URL 数 */
  fail: number
  /** 失败详情 */
  errors?: Array<{ url: string; message: string }>
}

/**
 * 带超时的 fetch
 */
async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

/**
 * 提交单条 URL 到 Yandex recrawl 队列
 *
 * Yandex recrawl/queue 接口一次只能提交一条 URL。
 */
async function pushOneToYandex(
  oauthToken: string,
  userId: string,
  hostId: string,
  url: string,
  timeoutMs: number,
): Promise<{ ok: boolean; status: number; message?: string }> {
  const endpoint = YANDEX_ENDPOINT_TEMPLATE.replace('{userId}', encodeURIComponent(userId)).replace(
    '{hostId}',
    encodeURIComponent(hostId),
  )
  try {
    const res = await fetchWithTimeout(
      endpoint,
      {
        method: 'POST',
        headers: {
          Authorization: `OAuth ${oauthToken}`,
          'Content-Type': 'application/json',
          'User-Agent': USER_AGENT,
        },
        body: JSON.stringify({ url }),
      },
      timeoutMs,
    )
    // 200 / 204 都视为成功
    if (res.ok || res.status === 204) {
      return { ok: true, status: res.status }
    }
    const text = await res.text().catch(() => '')
    return { ok: false, status: res.status, message: text.slice(0, 200) }
  } catch (err) {
    return { ok: false, status: 0, message: err instanceof Error ? err.message : String(err) }
  }
}

/**
 * 提交多条 URL 到 Yandex
 *
 * Yandex recrawl/queue 接口一次只能提交一条，因此内部串行循环。
 * 单条失败不影响后续 URL 提交，最终返回聚合结果。
 *
 * @param oauthToken Yandex OAuth Token（需 webmaster:write 权限）
 * @param userId Yandex 用户 ID
 * @param hostId Yandex 站点 ID（形如 https:example.com:443）
 * @param urls 要推送的 URL 列表
 * @param intervalMs 单条提交间隔（毫秒），默认 1100，避免打爆配额
 * @param timeoutMs 单次请求超时，默认 30000
 * @returns 推送结果
 */
export async function pushToYandex(
  oauthToken: string,
  userId: string,
  hostId: string,
  urls: string[],
  intervalMs: number = DEFAULT_INTERVAL_MS,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<YandexPushResult> {
  if (!oauthToken) {
    return { success: 0, ok: 0, fail: urls.length, errors: [{ url: '', message: 'YANDEX_OAUTH_TOKEN is empty' }] }
  }
  if (!userId || !hostId) {
    return { success: 0, ok: 0, fail: urls.length, errors: [{ url: '', message: 'userId/hostId is empty' }] }
  }
  if (urls.length === 0) {
    return { success: 0, ok: 0, fail: 0 }
  }

  const errors: Array<{ url: string; message: string }> = []
  let success = 0
  let fail = 0

  for (let i = 0; i < urls.length; i++) {
    const u = urls[i]
    const result = await pushOneToYandex(oauthToken, userId, hostId, u, timeoutMs)
    if (result.ok) {
      success++
    } else {
      fail++
      errors.push({ url: u, message: `HTTP ${result.status}: ${result.message ?? ''}` })
    }
    // 非最后一条时等待一段时间再推下一条
    if (i < urls.length - 1 && intervalMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, intervalMs))
    }
  }

  return {
    success,
    ok: success,
    fail,
    ...(errors.length > 0 ? { errors } : {}),
  }
}
