/**
 * IndexNow 协议封装
 *
 * 官方文档：https://www.indexnow.org/
 *
 * 协议说明：
 * - Bing / Yandex / Seznam 等搜索引擎联合支持的开放协议
 * - 一次提交，Bing/Yandex/Seznam 都能收到，覆盖度高
 * - key 必须能在 GET https://yourdomain.com/{key}.txt 访问到
 *
 * 速率限制：官方未给硬性 daily quota，建议 10,000/批，同 host 每秒不超过 1 次
 */

const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow'

/** 默认超时 */
const DEFAULT_TIMEOUT_MS = 30_000

/** 单次最大 URL 数（官方建议上限） */
const MAX_URLS_PER_REQUEST = 10_000

/** User-Agent */
const USER_AGENT = 'superutils-seo/1.0'

/** IndexNow 推送结果 */
export interface IndexNowPushResult {
  /** 成功提交的 URL 数（兼容 Service 端） */
  success: number
  /** ok 别名，与 success 含义相同 */
  ok: number
  /** 失败的 URL 数 */
  fail: number
  /** HTTP 状态码 */
  status: number
  /** 错误信息（如果有） */
  message?: string
}

/**
 * 带超时的 fetch（AbortController 实现）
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
 * 提交 URL 到 IndexNow
 *
 * 失败时不抛错，返回结果对象（让调用方决定重试或放弃）。
 *
 * @param key IndexNow key（32 位 hex，与站点上的 {key}.txt 文件内容一致）
 * @param keyLocation key 验证文件 URL（可选但强烈推荐）
 * @param host 站点域名（不带协议，如 example.com）
 * @param urls 要推送的 URL 列表（不超过 10,000）
 * @param timeoutMs 超时毫秒，默认 30000
 * @returns 推送结果
 */
export async function pushToIndexNow(
  key: string,
  keyLocation: string,
  host: string,
  urls: string[],
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<IndexNowPushResult> {
  if (!key) {
    return { success: 0, ok: 0, fail: urls.length, status: 0, message: 'INDEXNOW_KEY is empty' }
  }
  if (!host) {
    return { success: 0, ok: 0, fail: urls.length, status: 0, message: 'host is empty' }
  }
  if (urls.length === 0) {
    return { success: 0, ok: 0, fail: 0, status: 200 }
  }
  // 2026-10-22 扩全量推送：协议单请求上限 10000 条，超限自动分批多请求，结果聚合
  if (urls.length > MAX_URLS_PER_REQUEST) {
    const batches: string[][] = []
    for (let i = 0; i < urls.length; i += MAX_URLS_PER_REQUEST) {
      batches.push(urls.slice(i, i + MAX_URLS_PER_REQUEST))
    }
    let ok = 0
    let fail = 0
    let lastStatus = 0
    const messages: string[] = []
    for (const [i, batch] of batches.entries()) {
      const r = await pushToIndexNow(key, keyLocation, host, batch, timeoutMs)
      ok += r.ok
      fail += r.fail
      if (r.status) lastStatus = r.status
      if (r.message) messages.push(`batch#${i + 1}: ${r.message}`)
      // 相邻批之间小间隔防限流
      if (i < batches.length - 1) await new Promise((s) => setTimeout(s, 2000))
    }
    return {
      success: fail === 0 ? urls.length : 0,
      ok,
      fail,
      status: lastStatus,
      message: messages.join(' | ').slice(0, 300) || `${batches.length} batches`,
    }
  }

  const body = {
    host,
    key,
    keyLocation: keyLocation || `https://${host}/${key}.txt`,
    urlList: urls,
  }

  try {
    const res = await fetchWithTimeout(
      INDEXNOW_ENDPOINT,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'User-Agent': USER_AGENT,
        },
        body: JSON.stringify(body),
      },
      timeoutMs,
    )
    // 200 全部成功，202 部分被接受
    if (res.status === 200 || res.status === 202) {
      return { success: urls.length, ok: urls.length, fail: 0, status: res.status }
    }
    const text = await res.text().catch(() => '')
    return {
      success: 0,
      ok: 0,
      fail: urls.length,
      status: res.status,
      message: text.slice(0, 300),
    }
  } catch (err) {
    return {
      success: 0,
      ok: 0,
      fail: urls.length,
      status: 0,
      message: err instanceof Error ? err.message : String(err),
    }
  }
}
