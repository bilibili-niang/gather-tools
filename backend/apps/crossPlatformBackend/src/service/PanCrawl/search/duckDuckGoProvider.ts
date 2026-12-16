import type { PanCrawlSearchProvider, SearchPage, SearchResult } from './types'
import { DESKTOP_UA, requestWithTimeout } from '@/utils/httpFetch'

export interface DuckDuckGoProviderOptions {
  /** 地区（仅作为记录用途，实际 DDG HTML 无明确地区参数） */
  region?: string
  /** 每页最大结果数 */
  maxResults?: number
  /** 单次请求超时（毫秒） */
  timeoutMs?: number
  /** 测试用 fetch 替身 */
  fetchImpl?: typeof fetch
}

/**
 * DuckDuckGo HTML 端点搜索 Provider
 *
 * - 无需 apiKey（公开 HTML 端点）
 * - 走 GET https://html.duckduckgo.com/html/?q=<query>
 * - 必须设 User-Agent，否则被拒
 * - 限频严（单 IP 每分钟 ~20-30 次易触发 CAPTCHA），适合开发/调试
 *
 * 来源：用户需求 2026-08-28 —— 内置可改可启用但不可删
 */
export class DuckDuckGoProvider implements PanCrawlSearchProvider {
  private readonly options: Required<Pick<DuckDuckGoProviderOptions, 'maxResults' | 'timeoutMs' | 'region'>> & DuckDuckGoProviderOptions

  constructor(options: DuckDuckGoProviderOptions = {}) {
    this.options = {
      region: options.region || 'cn',
      maxResults: Math.min(50, Math.max(1, options.maxResults !== undefined ? Number(options.maxResults) : 10)),
      timeoutMs: options.timeoutMs || 15000,
      fetchImpl: options.fetchImpl
    }
  }

  async search(query: string, page: number): Promise<SearchPage> {
    // DDG HTML 端点不支持翻页（page 参数无效），page > 1 直接返回空
    if (page > 1) {
      return { results: [], searchUrl: `DuckDuckGo: ${query}`, page }
    }

    const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`
    const response = await requestWithTimeout(
      url,
      {
        method: 'GET',
        headers: {
          'User-Agent': DESKTOP_UA,
          'Accept': 'text/html,application/xhtml+xml',
          'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8'
        }
      },
      this.options.timeoutMs,
      this.options.fetchImpl || fetch
    )

    if (!response.ok) {
      throw new Error(`DuckDuckGo 请求失败: HTTP ${response.status}`)
    }

    const html = await response.text()
    const results = this.parseHtml(html).slice(0, this.options.maxResults)

    return {
      results,
      searchUrl: `DuckDuckGo: ${query}`,
      page
    }
  }

  /** 从 DuckDuckGo HTML 中提取结果。结构稳定：result__a / result__snippet */
  private parseHtml(html: string): SearchResult[] {
    const results: SearchResult[] = []
    // DDG 的结果容器通常包含 class="result" 的链接区
    // 链接模式：<a class="result__a" href="...">title</a>
    const linkRegex = /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g
    const snippetRegex = /<a[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>/g

    const snippets: string[] = []
    let s: RegExpExecArray | null
    while ((s = snippetRegex.exec(html)) !== null) {
      snippets.push(s[1].replace(/<[^>]+>/g, '').trim())
    }

    let m: RegExpExecArray | null
    let i = 0
    while ((m = linkRegex.exec(html)) !== null) {
      let url = m[1]
      // DDG 的 href 是 //duckduckgo.com/l/?uddg=<encoded>&... 跳转链
      // 提取真实 URL
      const uddgMatch = url.match(/[?&]uddg=([^&]+)/)
      if (uddgMatch) {
        try {
          url = decodeURIComponent(uddgMatch[1])
        } catch {
          // 解码失败保留原始
        }
      } else if (url.startsWith('//')) {
        url = 'https:' + url
      } else if (url.startsWith('/')) {
        url = 'https://duckduckgo.com' + url
      }

      const title = m[2].replace(/<[^>]+>/g, '').trim()
      const snippet = snippets[i] || ''

      if (title && url) {
        results.push({ title, url, snippet })
        i++
      }
    }

    return results
  }
}