/**
 * 页面探索线：fetch 搜索结果页 → cheerio 解析 → 提取网盘链接候选文本
 *
 * 从 .temp/pan-crawl-pipeline-demo.ts 回迁（2026-09-04）：
 * - 正文容器定向提取（信噪比高）+ 全页链接兜底 + 正文文本参与提码线索
 * - 产出的候选文本复用 panLinkExtractor 的清洗/去重/平台识别链路，
 *   通过扩展 extractPanLinks 输入类型无缝接入现有管线
 * - 探索是增强项：单页失败/超时静默跳过，绝不阻塞爬取主流程
 *
 * 2026-09-04 工程化收敛：
 * - UA/超时/编码/标题 四件套收敛到 httpUtil（原与 htmlPageParser 逐行重复）
 * - 候选按 URL 去重（避免同 URL 重复抓页）；"网盘关键词优先"排序
 * - 串行抓取改 3 路受控并发（6 页约 12s → 约 4s）
 */
import * as cheerio from 'cheerio'
import type { SearchResult } from './types'
import { fetchWithTimeout, detectCharset, decodeBody, extractHtmlTitle } from '@/utils/httpFetch'
import { PAN_CRAWL_JUNK_URL, PAN_CRAWL_PAN_HINT } from '../constants'

const FETCH_TIMEOUT_MS = 12_000
const MAX_PAGES_PER_KEYWORD = 6
/** 受控并发（防目标站频控） */
const CONCURRENCY = 3

/** 正文中无网盘价值的站点 / 网盘关键词优先排序：收敛到 constants（原 4 份黑名单各自漂移） */
const JUNK_URL = PAN_CRAWL_JUNK_URL
const PAN_HINT = PAN_CRAWL_PAN_HINT

/** 正文容器选择器优先级：常见 CMS 正文容器 → article */
const CONTENT_SELECTORS = [
  '.article-content', '.content', '#content', '.post-content', '.entry-content',
  '.article-body', '.detail', '.main-content', 'article'
]

async function fetchHtml(url: string): Promise<{ status: number; html: string } | null> {
  try {
    const res = await fetchWithTimeout(url, FETCH_TIMEOUT_MS)
    const buf = new Uint8Array(await res.arrayBuffer())
    const charset = detectCharset(res.headers.get('content-type'), buf)
    return { status: res.status, html: decodeBody(buf, charset) }
  } catch {
    return null
  }
}

interface ParsedPage {
  /** 正文容器内链接（定向，信噪比高） */
  contentHrefs: string[]
  /** 全页链接（兜底） */
  allHrefs: string[]
  /** 正文可见文本（提码/关键词线索） */
  text: string
}

export function parseHtmlWithCheerio(html: string): ParsedPage {
  const $ = cheerio.load(html)
  $('script, style, noscript, template, svg').remove()

  const collectHrefs = (scope: cheerio.Cheerio<any>): string[] => {
    const out: string[] = []
    scope.find('a[href]').each((_i, el) => {
      const href = $(el).attr('href')
      if (href) out.push(href)
    })
    return out
  }

  let contentHrefs: string[] = []
  for (const sel of CONTENT_SELECTORS) {
    const container = $(sel).first()
    if (container.length && container.find('a[href]').length >= 3) {
      contentHrefs = collectHrefs(container)
      break
    }
  }

  return {
    contentHrefs,
    allHrefs: collectHrefs($('body')),
    text: $('body').text().replace(/\s+/g, ' ').slice(0, 8000)
  }
}

/**
 * 页面探索：对搜索结果页做 fetch + cheerio 解析，产出"页面 HTML 线"候选。
 * 返回的候选以 SearchResult 形态（url=来源页, title/snippet 拼接提取文本）交回
 * extractPanLinks 统一清洗提链，source 标记为 search_url 的补充线。
 */
export async function harvestPageCandidates(results: SearchResult[]): Promise<SearchResult[]> {
  // 候选筛选：合法 URL + 非垃圾站 + 按 URL 去重 + 网盘关键词优先 + 截断上限
  const seenUrl = new Set<string>()
  const candidates = results
    .filter(r => {
      if (!/^https?:\/\//.test(r.url) || JUNK_URL.test(r.url) || seenUrl.has(r.url)) return false
      seenUrl.add(r.url)
      return true
    })
    .sort((a, b) => Number(PAN_HINT.test(b.title + b.snippet)) - Number(PAN_HINT.test(a.title + a.snippet)))
    .slice(0, MAX_PAGES_PER_KEYWORD)

  // provider 已预填正文（如 uapi fetch_full 返回的 full_content markdown）：免抓页直接透传
  const harvested: SearchResult[] = candidates.filter(r => r.pageHtml)

  // 其余候选走 fetch + cheerio：受控并发池（超过 CONCURRENCY 的排队等待，防目标站频控）
  const needFetch = candidates.filter(r => !r.pageHtml)
  let cursor = 0
  const workers = Array.from({ length: Math.min(CONCURRENCY, needFetch.length) }, async () => {
    while (cursor < needFetch.length) {
      const index = cursor
      cursor += 1
      const r = needFetch[index]
      const page = await fetchHtml(r.url)
      if (!page || page.status !== 200) continue
      try {
        const parsed = parseHtmlWithCheerio(page.html)
        // 正文容器链接优先，全页链接兜底；正文文本附带（参与提码线索）
        const texts = [
          parsed.contentHrefs.filter(x => /^https?:\/\//i.test(x)).join(' '),
          `${parsed.allHrefs.filter(x => /^https?:\/\//i.test(x)).join(' ')} ${parsed.text}`
        ].filter(Boolean)
        if (texts.length) {
          harvested.push({
            url: r.url,
            title: extractHtmlTitle(page.html) || r.title,
            snippet: '',
            pageHtml: texts.join('\n')
          })
        }
      } catch {
        // 解析失败静默跳过
      }
    }
  })
  await Promise.all(workers)
  return harvested
}
