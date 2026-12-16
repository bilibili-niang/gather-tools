import type { PanCrawlSearchProvider, SearchPage, SearchResult } from './types'
import { detailOnlyLogger } from '../../../config/log4j'
import { requestWithTimeout, RateLimitError } from '@/utils/httpFetch'

export interface UapiProviderOptions {
  apiKey: string
  /** 聚合搜索接口地址 */
  baseUrl?: string
  limit?: number
  timeoutMs?: number
  /** 站内搜索域名列表（资源站）：非空时搜索词追加 site:<domain> 逐站并发搜索，结果全部锁定为资源站页面 */
  siteFilters?: string[]
  fetchImpl?: typeof fetch
}

/** fetch_full 让服务端实时抓页提正文（实测 6s~20s+），聚合线客户端超时下限——防正文通道被 20s 缺省掐掉 */
const AGGREGATE_TIMEOUT_FLOOR_MS = 45_000

/** 聚合搜索返回的单条结果（uapis.cn 实际为顶层平铺结构） */
interface UapiResult {
  title: string
  url: string
  snippet: string
  domain: string
  source: string
  position: number
  score: number
  /** fetch_full=true 时返回的页面正文 markdown（服务端提取，非原始 HTML，实测约为原页 1/10 大小） */
  full_content?: string
}

/** 聚合搜索响应：兼容顶层平铺与 data 包裹两种结构 */
interface UapiResponse {
  code?: string
  message?: string
  total_results?: number
  results?: UapiResult[]
  data?: {
    results?: UapiResult[]
    sources?: Array<{ name: string; status: string; result_count: number }>
    process_time_ms?: number
  }
}

/**
 * Uapis 搜索聚合 Provider
 *
 * - POST {baseUrl}/api/v1/search/aggregate 聚合多搜索引擎
 * - 需要 apiKey（密钥）
 * - 支持分页（page 参数）
 */
export class UapiProvider implements PanCrawlSearchProvider {
  private readonly apiKey: string
  private readonly baseUrl: string
  private readonly limit: number
  private readonly timeoutMs: number
  private readonly siteFilters: string[]
  private readonly fetchImpl?: typeof fetch

  constructor(options: UapiProviderOptions) {
    if (!options.apiKey) throw new Error('UapiProvider: apiKey 不能为空')
    this.apiKey = options.apiKey
    this.baseUrl = options.baseUrl || 'https://uapis.cn/api/v1/search/aggregate'
    this.limit = Math.min(50, Math.max(1, options.limit || 10))
    this.timeoutMs = options.timeoutMs || 20000
    this.siteFilters = (options.siteFilters || []).filter(d => typeof d === 'string' && d.trim()).map(d => d.trim())
    this.fetchImpl = options.fetchImpl
  }

  async search(query: string, page: number, suffix?: string): Promise<SearchPage> {
    let results: SearchResult[]
    if (this.siteFilters.length > 0) {
      // 站内搜索模式：逐站并发 site: 搜索。站内搜索用纯关键词（忽略 suffix）——
      // 资源站本身全是网盘内容，拼上"网盘 夸克"等后缀反而把站内匹配杀死导致空结果
      const bareQuery = suffix ? query.replace(suffix, '').trim() : query
      const settled = await Promise.allSettled(
        this.siteFilters.map(domain => this.searchAggregate(`${bareQuery} site:${domain}`, page))
      )
      const seen = new Set<string>()
      results = settled
        .filter((r): r is PromiseFulfilledResult<SearchResult[]> => r.status === 'fulfilled')
        .flatMap(r => r.value)
        .filter(r => {
          if (!r.url || seen.has(r.url)) return false
          seen.add(r.url)
          return true
        })

      // 站内全空兜底：退回普通聚合搜索（带 suffix），避免空手
      if (results.length === 0) {
        detailOnlyLogger.trace(`[UapiProvider.search] 站内搜索全部为空，回退普通聚合搜索: ${query}`)
        results = await this.searchAggregateWithRetry(query, page)
      }
    } else {
      results = await this.searchAggregateWithRetry(query, page)
    }

    return {
      results,
      searchUrl: `Uapi: ${query}`,
      page
    }
  }

  /**
   * 聚合搜索（带一次 5xx 重试）：UAPI 免费层服务端间歇性 HTTP 500/502/503
   * （2026-09-10 实测同一关键词几分钟内自愈），延迟 2.5s 重试一次可显著降低
   * 单轮爬取的失败关键词占比；429/401 等其它错误不重试（分别有专门语义）。
   */
  private async searchAggregateWithRetry(query: string, page: number): Promise<SearchResult[]> {
    try {
      return await this.searchAggregate(query, page)
    } catch (e: any) {
      if (/HTTP 5\d\d/.test(String(e?.message))) {
        await new Promise(resolve => setTimeout(resolve, 2500))
        return await this.searchAggregate(query, page)
      }
      throw e
    }
  }

  /** 聚合搜索：解析顶层平铺 / data 包裹两种响应结构 */
  private async searchAggregate(query: string, page: number): Promise<SearchResult[]> {
    // fetch_full 让服务端实时抓页提正文，响应显著变慢（实测波动 6s~20s+），
    // 客户端超时下限放宽到 45s，避免正文通道被 20s 默认值掐掉
    const effectiveTimeout = Math.max(this.timeoutMs, AGGREGATE_TIMEOUT_FLOOR_MS)
    const response = await requestWithTimeout(
      this.baseUrl,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          // uapis 鉴权方式：OAuth Bearer Token（key 走 header；旧 body 方式被识别为访客 40次/天）
          'Authorization': `Bearer ${this.apiKey}`
        },
        body: JSON.stringify({
          query,
          limit: this.limit,
          page: Math.max(1, page),
          // 引擎服务端返回页面正文 markdown（2026-09-08 实测盘链无遗漏），经 pageHtml
          // 字段交给提链器，harvestPageCandidates 对已带正文的结果跳过二次抓页
          fetch_full: true
        })
      },
      effectiveTimeout,
      this.fetchImpl || fetch
    )

    // uapis 免费层限流：HTTP 429 + code=RATE_LIMIT_EXCEEDED（每日次数上限，次日 0 点重置）
    if (response.status === 429) {
      throw new RateLimitError('uapis', '搜索额度已用尽（RATE_LIMIT_EXCEEDED，每日上限次日重置）')
    }
    if (!response.ok) {
      throw new Error(`Uapi 请求失败: HTTP ${response.status}`)
    }

    const json = (await response.json()) as UapiResponse

    if (json.code && json.code !== 'SUCCESS') {
      if (json.code === 'RATE_LIMIT_EXCEEDED') {
        throw new RateLimitError('uapis', '搜索额度已用尽（RATE_LIMIT_EXCEEDED，每日上限次日重置）')
      }
      throw new Error(`Uapi 错误: ${json.code} - ${json.message}`)
    }

    const list = json.data?.results ?? json.results ?? []
    return list.map(item => ({
      title: item.title || '',
      url: item.url || '',
      snippet: item.snippet || '',
      // 正文 markdown 作为页面探索线的候选文本（URL 为明文，extractPanLinks 正则直接命中，
      // 且其自带 stripMarkdownUrlTail 清洗 markdown 残渣）
      pageHtml: item.full_content || undefined
    }))
  }
}
