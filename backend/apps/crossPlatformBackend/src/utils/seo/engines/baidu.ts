/**
 * 百度主动推送（普通收录）封装
 *
 * 官方文档：https://ziyuan.baidu.com/linksubmit（站长平台 → 普通收录 → API 推送）
 * 端点：POST http://data.zz.baidu.com/urls?site=<站点>&token=<推送令牌>
 * Body：text/plain，每行一条 URL
 * 响应：{"success":N,"remain":M}（当日剩余配额）；配额为站点级别
 *
 * 凭证：BAIDU_PUSH_TOKEN（站长平台获取）；为空时静默返回全 fail（对齐 indexnow 范例）
 */
const BAIDU_ENDPOINT = 'http://data.zz.baidu.com/urls'

const DEFAULT_TIMEOUT_MS = 30_000
const USER_AGENT = 'superutils-seo/1.0'

export interface BaiduPushResult {
  success: number
  ok: number
  fail: number
  /** 当日剩余配额（成功时返回） */
  remain?: number
  message?: string
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

/** 批量推送：urls 逐行拼接；site 与 token 来自站长平台 */
export async function pushToBaidu(site: string, token: string, urls: string[]): Promise<BaiduPushResult> {
  if (!token) return { success: 0, ok: 0, fail: urls.length, message: 'BAIDU_PUSH_TOKEN is empty' }
  if (!urls.length) return { success: 0, ok: 0, fail: 0 }

  try {
    const res = await fetchWithTimeout(
      `${BAIDU_ENDPOINT}?site=${encodeURIComponent(site)}&token=${encodeURIComponent(token)}`,
      {
        method: 'POST',
        headers: { 'content-type': 'text/plain', 'user-agent': USER_AGENT },
        body: urls.join('\n')
      },
      DEFAULT_TIMEOUT_MS
    )
    const json: any = await res.json().catch(() => null)
    if (!res.ok || !json || typeof json.success !== 'number') {
      return { success: 0, ok: 0, fail: urls.length, message: `HTTP ${res.status} ${JSON.stringify(json).slice(0, 120)}` }
    }
    return { success: json.success, ok: json.success, fail: urls.length - json.success, remain: json.remain }
  } catch (e) {
    return { success: 0, ok: 0, fail: urls.length, message: (e as Error).message }
  }
}
