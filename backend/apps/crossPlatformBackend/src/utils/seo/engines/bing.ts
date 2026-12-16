/**
 * Bing Webmaster API 封装
 *
 * 官方文档：https://www.bing.com/webmasters/help/api-7c7e3c7d
 *
 * 支持操作：
 * - SubmitUrlBatch（批量推送，单次最多 500 条）
 * - SubmitUrl（单条推送）
 *
 * 鉴权方式：
 * - Query: ?apikey=xxx
 * - Header: BingAPI-Key: xxx（推荐，避免 key 落到代理日志）
 *
 * 配额：账户级别月配额（10,000/月左右，详见 Bing Webmaster 后台）
 */

const BING_ENDPOINT_BATCH = 'https://ssl.bing.com/webmaster/api.svc/json/SubmitUrlBatch'

/** 默认超时：30 秒 */
const DEFAULT_TIMEOUT_MS = 30_000

/** 默认批量大小：Bing 文档建议单次不超过 500 */
const DEFAULT_BATCH_SIZE = 500

/** User-Agent */
const USER_AGENT = 'superutils-seo/1.0'

/** 推送结果 */
export interface BingPushResult {
  /** 成功的 URL 数（别名 ok，兼容 Service 端统一调用） */
  success: number
  /** ok 别名，与 success 含义相同 */
  ok: number
  /** 失败的 URL 数 */
  fail: number
  /** 失败详情（按 batch 维度） */
  errors?: Array<{ url: string; message: string }>
}

/**
 * 带超时的 fetch（用 AbortController 实现）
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
 * 提交一批 URL 到 Bing Webmaster
 *
 * 内部按 batchSize 分批调用 SubmitUrlBatch，每批最多 500 条。
 * 失败时不抛错，而是把失败计数累加到结果里返回。
 *
 * @param apiKey Bing Webmaster API Key
 * @param siteUrl 已验证的站点 URL（如 https://example.com）
 * @param urls 要推送的 URL 列表
 * @param batchSize 每批大小，默认 500
 * @param timeoutMs 单次请求超时毫秒，默认 30000
 * @returns 推送结果（包含成功/失败计数）
 */
export async function pushToBing(
  apiKey: string,
  siteUrl: string,
  urls: string[],
  batchSize: number = DEFAULT_BATCH_SIZE,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<BingPushResult> {
  if (!apiKey) {
    return { success: 0, ok: 0, fail: urls.length, errors: [{ url: '', message: 'BING_WEBMASTER_API_KEY is empty' }] }
  }
  if (!siteUrl) {
    return { success: 0, ok: 0, fail: urls.length, errors: [{ url: '', message: 'siteUrl is empty' }] }
  }
  if (urls.length === 0) {
    return { success: 0, ok: 0, fail: 0 }
  }

  const errors: Array<{ url: string; message: string }> = []
  let success = 0
  let fail = 0

  for (let i = 0; i < urls.length; i += batchSize) {
    const batch = urls.slice(i, i + batchSize)
    const url = `${BING_ENDPOINT_BATCH}?apikey=${encodeURIComponent(apiKey)}`
    try {
      const res = await fetchWithTimeout(
        url,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'BingAPI-Key': apiKey,
            'User-Agent': USER_AGENT,
          },
          body: JSON.stringify({ siteUrl, urlList: batch }),
        },
        timeoutMs,
      )
      if (res.ok) {
        success += batch.length
      } else {
        const text = await res.text().catch(() => '')
        fail += batch.length
        for (const u of batch) {
          errors.push({ url: u, message: `HTTP ${res.status}: ${text.slice(0, 200)}` })
        }
      }
    } catch (err) {
      fail += batch.length
      const msg = err instanceof Error ? err.message : String(err)
      for (const u of batch) {
        errors.push({ url: u, message: msg })
      }
    }
  }

  return {
    success,
    ok: success,
    fail,
    ...(errors.length > 0 ? { errors } : {}),
  }
}
