/**
 * Google sitemap ping 封装
 *
 * 官方文档：https://developers.google.com/search/docs/specialty/sitemaps/ping
 *
 * 说明：
 * - Google 不提供普通页面的 Indexing API（仅 JobPosting/News/Video）
 * - 这里用 GET https://www.google.com/ping?sitemap={url} 通知 Google
 * - 这只是 ping，不是真实推送；真实收录由爬虫决定
 * - 不带鉴权，频繁调用会被 Google 忽略
 */

const GOOGLE_PING_ENDPOINT = 'https://www.google.com/ping'

/** 默认超时 */
const DEFAULT_TIMEOUT_MS = 15_000

/** User-Agent */
const USER_AGENT = 'superutils-seo/1.0'

/**
 * ping Google sitemap
 *
 * @param sitemapUrl 完整的 sitemap.xml 地址（必须 URL-encoded）
 * @param timeoutMs 超时毫秒，默认 15000
 * @returns { success, status }
 */
export async function pingGoogleSitemap(
  sitemapUrl: string,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<{ success: boolean; status: number }> {
  if (!sitemapUrl) {
    return { success: false, status: 0 }
  }
  const u = new URL(GOOGLE_PING_ENDPOINT)
  u.searchParams.set('sitemap', sitemapUrl)

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(u.toString(), {
      method: 'GET',
      headers: { 'User-Agent': USER_AGENT },
      signal: controller.signal,
      redirect: 'follow',
    })
    return { success: res.ok, status: res.status }
  } catch {
    return { success: false, status: 0 }
  } finally {
    clearTimeout(timer)
  }
}
