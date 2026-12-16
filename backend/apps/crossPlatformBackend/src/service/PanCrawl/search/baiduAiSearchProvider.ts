import type { PanCrawlSearchProvider, SearchPage, SearchResult } from './types'
import { detailOnlyLogger } from '../../../config/log4j'
import { HtmlPageParser } from './htmlPageParser'
import { requestWithTimeout, RateLimitError } from '@/utils/httpFetch'
import { PAN_CRAWL_PAN_HOST } from '../constants'

export interface BaiduAiSearchProviderOptions {
  /** 千帆 API Key（控制台 → 安全认证 → API Key，bce-v3/ALTAK-... 形式） */
  apiKey?: string
  /** 千帆 endpoint（默认 https://qianfan.baidubce.com） */
  baseUrl?: string
  /** 模型（默认 ernie-4.5-turbo-32k；AI 搜索需 ERNIE 系列） */
  model?: string
  /** 启用深度搜索（消耗更高但引用更全，默认 true） */
  enableDeepSearch?: boolean
  /** 输出最大引用数（限制 content 抽取 + references 总数，默认 20） */
  maxResults?: number
  /** 单次请求超时（毫秒） */
  timeoutMs?: number
  /** 系统指令（约束 AI 输出格式，默认强制列举 URL） */
  instruction?: string
  /** 对 references 来源页做二级解析抓 HTML <title>（替换 title 字段）。消耗：每 URL 一个 fetch */
  deepParse?: boolean
  /** 二级解析最多并发/抓取数 */
  deepParseLimit?: number
  deepParseConcurrency?: number
  /** 测试用 fetch 替身 */
  fetchImpl?: typeof fetch
}

const DEFAULT_BASE_URL = 'https://qianfan.baidubce.com'
const DEFAULT_MODEL = 'ernie-4.5-turbo-32k'
const DEFAULT_INSTRUCTION =
  '请基于公开信息回答。引用来源时，每个 markdown 链接 `[文本](URL)` 的【文本】必须是被引用页面的真实标题（影视名称/资源标题/文章标题），不要使用站点名称（不要写"百度贴吧"、"微信公众号"等）。例如 `[狂飙 全集 4K](https://pan.baidu.com/s/xxx)`。若无法确定标题，文本可直接写 URL。'

const MARKDOWN_LINK = /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g

/**
 * 清洗 title：剥离常见来源前缀/装饰括号、压缩空白、限制 60 字
 * 处理 "来源: 百度贴吧" / "【知乎】xxx" / "[微信公众号]xxx" 等噪声
 */
const cleanTitle = (raw: string): string => {
  if (!raw) return ''
  let t = String(raw)
    // 去掉前缀来源标注（中英文冒号、横线、点号、方括号包裹）
    .replace(/^\s*(?:来源|转载|原文|via|From)[:：\-\.\s]+/i, '')
    // 去掉成对中文/方括号包裹的标签
    .replace(/^\s*[【\[「『](.*?)[】\]」』]\s*/u, '$1')
    // 去掉尾部方括号/破折号/句号
    .replace(/\s*[】\]」』\-]+\s*$/u, '')
    // 压缩空白
    .replace(/\s+/g, ' ')
    .trim()
  // 截断过长标题
  if (t.length > 60) t = t.slice(0, 57) + '...'
  return t
}

/**
 * 用 URL 末段作为 fallback 标题（最后非空路径段去掉扩展名）
 * 例如 https://pan.baidu.com/s/1aplgojRGU7DWN6cyTRGyEg → "1aplgojRGU7DWN6cyTRGyEg"
 * 仅在 cleanTitle 仍为空时启用
 */
const urlFallbackTitle = (url: string): string => {
  try {
    const u = new URL(url)
    const segs = u.pathname.split('/').filter(Boolean)
    if (!segs.length) return u.hostname
    const last = segs[segs.length - 1].replace(/\.[a-z0-9]+$/i, '')
    return last || u.hostname
  } catch {
    return url
  }
}

/**
 * 百度千帆 AI 搜索 Provider
 *
 * - 调用 POST {baseUrl}/v2/ai_search/chat/completions（OpenAI 兼容 chat 协议）
 * - 鉴权：Authorization: Bearer <API Key>（千帆控制台 → API Key，非 BCE access_token）
 * - 返回 AI 生成的对话答案，内嵌 markdown 引用 [title](url)；
 *   部分响应顶层含 references[]（{title,url,content}），更结构化
 * - 不支持真正翻页：page > 1 直接返回空（与 DuckDuckGo 一致）
 * - 响应本质是 LLM 摘要，引用 URL 数量低于 SERP（典型 5~15 条 vs SERP 20~50），
 *   但精准度更高，适合作为「高精度补充 provider」搭配 SERP 使用
 *
 * 来源：用户需求 2026-09-02 —— 内置 provider，启动时确保存在，不可删除
 */
export class BaiduAiSearchProvider implements PanCrawlSearchProvider {
  private readonly options: Required<Pick<BaiduAiSearchProviderOptions, 'baseUrl' | 'model' | 'enableDeepSearch' | 'maxResults' | 'timeoutMs' | 'instruction'>> & BaiduAiSearchProviderOptions
  private readonly deepParse: boolean
  private readonly deepParseLimit: number
  private readonly deepParseConcurrency: number
  private readonly pageParser: HtmlPageParser

  constructor(options: BaiduAiSearchProviderOptions = {}) {
    this.options = {
      apiKey: options.apiKey,
      baseUrl: (options.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, ''),
      model: options.model || DEFAULT_MODEL,
      enableDeepSearch: options.enableDeepSearch !== false,
      maxResults: Math.min(50, Math.max(1, options.maxResults !== undefined ? Number(options.maxResults) : 20)),
      timeoutMs: options.timeoutMs || 30000,
      instruction: options.instruction || DEFAULT_INSTRUCTION,
      fetchImpl: options.fetchImpl
    }
    this.deepParse = options.deepParse !== false
    this.deepParseLimit = Math.min(10, Math.max(1, options.deepParseLimit || 6))
    this.deepParseConcurrency = Math.min(5, Math.max(1, options.deepParseConcurrency || 3))
    this.pageParser = new HtmlPageParser({ timeoutMs: 12000, fetchImpl: options.fetchImpl })
  }

  async search(query: string, page: number, suffix?: string): Promise<SearchPage> {
    // 千帆 AI 搜索不支持传统翻页，每条 query 只调一次
    if (page > 1) {
      return { results: [], searchUrl: `Baidu AI Search: ${query}`, page }
    }

    const apiKey = this.options.apiKey
    if (!apiKey) {
      throw new Error('百度千帆 AI 搜索缺少 apiKey 配置')
    }

    const finalQuery = suffix ? `${query} ${suffix}`.trim() : query
    const url = `${this.options.baseUrl}/v2/ai_search/chat/completions`
    const body = {
      messages: [{ role: 'user', content: finalQuery }],
      stream: false,
      model: this.options.model,
      instruction: this.options.instruction,
      enable_corner_markers: true,
      enable_deep_search: this.options.enableDeepSearch
    }

    const response = await requestWithTimeout(
      url,
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(body)
      },
      this.options.timeoutMs,
      this.options.fetchImpl || fetch
    )

    if (response.status === 429) throw new RateLimitError('百度千帆')
    if (!response.ok) {
      const errText = await response.text().catch(() => '')
      throw new Error(`百度千帆 AI 搜索请求失败: HTTP ${response.status} ${errText.slice(0, 200)}`)
    }

    const payload = (await response.json()) as {
      choices?: Array<{ message?: { content?: string; references?: any[] } }>
      references?: Array<{ title?: string; url?: string; content?: string }>
    }

    const message = payload.choices?.[0]?.message
    const content = message?.content || ''
    const refsTop = (payload as any).references as any[] | undefined
    const refsInMsg = message?.references as any[] | undefined
    const references = refsTop || refsInMsg || []

    const results = await this.buildResults(content, references)
    const finalResults = this.deepParse
      ? await this.overrideTitlesByDeepParse(results)
      : results
    const sliced = finalResults.slice(0, this.options.maxResults)
    detailOnlyLogger.trace(
      `[BaiduAiSearchProvider] AI 返回 ${sliced.length} 条（词="${finalQuery}" 模型=${this.options.model} 深度=${this.options.enableDeepSearch} 二级解析=${this.deepParse}）`
    )

    return {
      results: sliced,
      searchUrl: `Baidu AI Search: ${finalQuery}`,
      page
    }
  }

  /**
   * 拼接两路引用源：content 中 markdown 链接 + 顶层 references 数组
   * 同 URL 保留先出现者；title 经 cleanTitle 清洗，清洗后为空用 urlFallbackTitle 兜底
   * snippet：references.content；markdown 路径 snippet 留空（响应里没有摘要字段）
   */
  private buildResults(content: string, references: any[]): SearchResult[] {
    const seen = new Set<string>()
    const results: SearchResult[] = []

    // 1. markdown 链接（[title](url)）
    let m: RegExpExecArray | null
    const mdRegex = new RegExp(MARKDOWN_LINK.source, 'g')
    while ((m = mdRegex.exec(content)) !== null) {
      const url = m[2].trim()
      if (!url || seen.has(url)) continue
      seen.add(url)
      const cleaned = cleanTitle(m[1] || '')
      results.push({ title: cleaned || urlFallbackTitle(url), url, snippet: '' })
    }

    // 2. references 数组（百度 AI 搜索的标准结构化引用）
    for (const ref of references) {
      const url = String(ref?.url || '').trim()
      if (!url || seen.has(url)) continue
      seen.add(url)
      const raw = String(ref?.title || ref?.web_anchor || '').trim()
      const cleaned = cleanTitle(raw)
      const title = cleaned || urlFallbackTitle(url)
      const snippet = String(ref?.content || '').trim()
      results.push({ title, url, snippet })
    }

    return results
  }

  /**
   * 二级解析：用 HtmlPageParser 抓 results 的 HTML <title>，
   * 仅当 HTML title 看起来"有意义"（长度合理且不像网盘错误页文案）时覆盖原 title。
   * 跳过网盘直链域名（HTML title 无意义：链接不存在/请输入提取码）
   * 失败静默保留原 title
   */
  private async overrideTitlesByDeepParse(results: SearchResult[]): Promise<SearchResult[]> {
    // 网盘直链域名收敛到 constants（原本地正则与 uapi/harvester 各自漂移）
    const targets = results
      .filter(r => !PAN_CRAWL_PAN_HOST.test(r.url))
      .slice(0, this.deepParseLimit)

    if (!targets.length) return results

    const titles = new Map<string, string>()
    let cursor = 0
    const workers = Array.from({ length: this.deepParseConcurrency }, async () => {
      while (cursor < targets.length) {
        const idx = cursor++
        const r = targets[idx]
        const parsed = await this.pageParser.parse(r.url)
        if (parsed && parsed.title && this.isMeaningfulTitle(parsed.title)) {
          titles.set(r.url, cleanTitle(parsed.title))
        }
      }
    })
    await Promise.all(workers)

    let hit = 0
    const out = results.map(r => {
      const t = titles.get(r.url)
      if (t) { hit++; return { ...r, title: t } }
      return r
    })
    detailOnlyLogger.trace(`[BaiduAiSearchProvider] 二级解析命中 ${hit}/${targets.length} 个标题`)
    return out
  }

  /** 标题合理性：长度 4~120，且不是常见网盘错误页/默认页文案 */
  private isMeaningfulTitle(title: string): boolean {
    if (!title) return false
    const t = title.trim()
    if (t.length < 4 || t.length > 120) return false
    const bad = /(链接不存在|请输入提取码|页面不存在|404|访问受限|验证|百度网盘|网盘链接|夸克网盘)/i
    return !bad.test(t)
  }
}