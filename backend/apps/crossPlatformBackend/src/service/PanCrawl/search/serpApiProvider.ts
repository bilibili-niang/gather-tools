import type { PanCrawlSearchProvider, SearchPage, SearchResult } from './types'
import { requestWithTimeout, RateLimitError } from '@/utils/httpFetch'

export interface SerpApiProviderOptions {
  apiKey?: string
  endpoint?: string
  engine?: string
  language?: string
  country?: string
  num?: number
  fetchImpl?: typeof fetch
  timeoutMs?: number
}

export class SerpApiProvider implements PanCrawlSearchProvider {
  private readonly options: Required<Pick<SerpApiProviderOptions, 'endpoint' | 'engine' | 'language' | 'country' | 'num' | 'timeoutMs'>> & SerpApiProviderOptions

  constructor(options: SerpApiProviderOptions = {}) {
    this.options = {
      apiKey: options.apiKey || process.env.SERPAPI_KEY,
      endpoint: options.endpoint || process.env.SERPAPI_ENDPOINT || 'https://serpapi.com/search.json',
      engine: options.engine || process.env.SERPAPI_ENGINE || 'google',
      language: options.language || process.env.SERPAPI_LANGUAGE || 'zh-cn',
      country: options.country || process.env.SERPAPI_COUNTRY || 'cn',
      num: Math.min(20, Math.max(1, Number(options.num || process.env.SERPAPI_NUM || 10))),
      fetchImpl: options.fetchImpl || fetch,
      timeoutMs: options.timeoutMs || 15000
    }
  }

  async search(query: string, page: number): Promise<SearchPage> {
    if (!this.options.apiKey) throw new Error('SERPAPI_KEY 未配置')
    const url = new URL(this.options.endpoint)
    url.searchParams.set('engine', this.options.engine)
    url.searchParams.set('q', query)
    url.searchParams.set('num', String(this.options.num))
    url.searchParams.set('start', String(Math.max(0, page - 1) * this.options.num))
    url.searchParams.set('hl', this.options.language)
    url.searchParams.set('gl', this.options.country)
    url.searchParams.set('api_key', this.options.apiKey)

    const response = await requestWithTimeout(url.toString(), {}, this.options.timeoutMs, this.options.fetchImpl)
    if (response.status === 429) throw new RateLimitError('SerpAPI')
    if (!response.ok) throw new Error(`SerpAPI 请求失败: HTTP ${response.status}`)
    const payload = await response.json() as any
    if (payload?.error) throw new Error(String(payload.error))
    const results: SearchResult[] = (payload?.organic_results || [])
      .map((item: any) => ({ title: String(item?.title || ''), url: String(item?.link || ''), snippet: String(item?.snippet || '') }))
      .filter((item: SearchResult) => item.title && item.url)
    return { results, searchUrl: url.toString().replace(this.options.apiKey, '***'), page }
  }
}
