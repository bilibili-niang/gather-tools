import type { KeywordProvider } from '../PanCrawlService'
import { error as logError, detailOnlyLogger } from '@/config/log4j'
import { sampleFromLibrary, shuffleArray } from './keywordLibrary'
import { DESKTOP_UA, requestWithTimeout } from '@/utils/httpFetch'
import KeywordRepository from '@/repository/KeywordRepository'

interface MovieItem {
  title: string
  source: string
}

/** 规范化标题：去除首尾空格、合并内部空格、转小写 */
const normalizeTitle = (title: string): string => {
  return title.trim().replace(/\s+/g, '').toLowerCase()
}

/** 关键词来源（前端传 string[]，后端归一化）；'maoyan' 已下线仅作历史配置兼容 */
export type KeywordSource = 'douban' | 'maoyan'

/** 豆瓣 tag：热门 / 高分走 movie，电视剧 / 综艺走 tv */
export type DoubanTag = '热门' | '高分' | '电视剧' | '综艺'

/** 豆瓣 tag → 豆瓣搜索 API 参数映射 */
const DOUBAN_TAG_API_MAP: Record<DoubanTag, { type: 'movie' | 'tv'; tag: string }> = {
  热门: { type: 'movie', tag: '热门' },
  高分: { type: 'movie', tag: '豆瓣高分' },
  电视剧: { type: 'tv', tag: '热门' },
  综艺: { type: 'tv', tag: '综艺' }
}

export interface MovieKeywordCollectorOptions {
  /** 来源列表，默认 ['douban']（maoyan 已下线，见 fetchFromSource 注释） */
  sources?: KeywordSource[]
  /** 豆瓣标签列表（多 tag 轮换），默认 ['热门'] */
  doubanTags?: DoubanTag[]
  /** 自定义 fetch（测试用） */
  fetchImpl?: typeof fetch
}

/**
 * 电影/电视关键词收集器
 * - 多来源：豆瓣（多 tag 聚合）+ 猫眼
 * - suffix 已不在此处拼接（统一在 PanCrawlService.runTask 拼接），返回纯标题
 * - tag 聚合：遍历全部配置的 doubanTags 扩大候选池（单标签池太小，冷却过滤后经常不足）
 * - 同源去重 + 跨源去重按 title 完全匹配
 */
export class MovieKeywordCollector implements KeywordProvider {
  private readonly sources: KeywordSource[]
  private readonly doubanTags: DoubanTag[]
  private readonly fetchImpl: typeof fetch

  constructor(options: MovieKeywordCollectorOptions = {}) {
    this.sources = options.sources || ['douban']
    this.doubanTags = options.doubanTags && options.doubanTags.length > 0 ? options.doubanTags : ['热门', '高分', '电视剧', '综艺']
    this.fetchImpl = options.fetchImpl || fetch
  }

  async collect(input: {
    keywordLimit: number
    pageLimit: number
    /** 按任务配置传入（无状态：并发任务互不污染；缺省用构造配置） */
    sources?: KeywordSource[]
    doubanTags?: DoubanTag[]
  }): Promise<string[]> {
    const { keywordLimit } = input
    const sources = input.sources?.length ? input.sources : this.sources
    const doubanTags = input.doubanTags?.length ? input.doubanTags : this.doubanTags
    const allMovies: MovieItem[] = []

    // 从各来源爬取电影列表；douban 来源遍历全部标签聚合
    for (const source of sources) {
      try {
        const movies: MovieItem[] = []
        if (source === 'douban') {
          for (const tag of doubanTags) {
            try {
              const list = await this.fetchDoubanByTag(tag)
              movies.push(...list)
              detailOnlyLogger.trace(`[MovieKeywordCollector] douban tag=${tag} 获取 ${list.length} 部`)
            } catch (e: any) {
              // 网络抖动是常态，降级为 trace 级别
              detailOnlyLogger.trace(`[MovieKeywordCollector] douban tag=${tag} 获取失败: ${e?.message}`)
            }
          }
        } else {
          movies.push(...(await this.fetchFromSource(source)))
        }
        allMovies.push(...movies)
        detailOnlyLogger.trace(`[MovieKeywordCollector] 从 ${source} 合计获取 ${movies.length} 部电影`)
      } catch (e: any) {
        logError(`[MovieKeywordCollector] 从 ${source} 获取电影失败: ${e?.message}`)
      }
    }

    if (allMovies.length === 0) {
      detailOnlyLogger.trace('[MovieKeywordCollector] 未获取到任何电影')
      return []
    }

    // 混入内置经典片库：豆瓣/猫眼每日热门偏新片，老片网盘资源密度更高。
    // 先聚合外部来源候选，不足 keywordLimit 时按缺口补足片库（避免外部全挂时片库独占）
    const externalCount = allMovies.length
    const libraryCount = externalCount >= keywordLimit ? Math.min(20, keywordLimit) : keywordLimit - externalCount
    for (const title of sampleFromLibrary(libraryCount)) {
      allMovies.push({ title, source: 'library' })
    }

    // 去重（按规范化后的电影名称：去除空格、转小写）
    const seen = new Set<string>()
    const uniqueMovies = allMovies.filter(m => {
      const normalized = normalizeTitle(m.title)
      if (seen.has(normalized)) return false
      seen.add(normalized)
      return true
    })

    // 随机打乱并取指定数量（Fisher-Yates，sort(() => Math.random() - 0.5) 分布有偏已弃用）
    const shuffled = shuffleArray(uniqueMovies)
    const selected = shuffled.slice(0, Math.min(keywordLimit, shuffled.length))

    // 返回纯标题（suffix 不再内拼，由 runTask 统一拼接）
    const keywords = selected.map(m => m.title)

    // 新增：创建关键词记录（异步，不阻塞主流程）
    const keywordRepo = new KeywordRepository()
    for (const keyword of keywords) {
      try {
        const source = selected.find(m => m.title === keyword)?.source || 'unknown'
        await keywordRepo.findOrCreate(keyword, source, source)
      } catch (e) {
        // 静默忽略：不影响主流程
        detailOnlyLogger.trace(`[MovieKeywordCollector] 创建关键词记录失败: ${keyword} - ${(e as any)?.message}`)
      }
    }

    detailOnlyLogger.trace(`[MovieKeywordCollector] 选择 ${keywords.length} 个关键词`)
    return keywords
  }

  private async fetchFromSource(source: KeywordSource): Promise<MovieItem[]> {
    switch (source) {
      case 'douban':
        // 兜底：直接取热门（已通过 fetchDoubanByTag 处理）
        return this.fetchDoubanByTag('热门')
      case 'maoyan':
        // 猫眼源已下线（2026-09-10）：非官方接口频繁 fetch failed，且热映/即将上映
        // 处于影院窗口期、网盘资源密度极低——语义不适合本站。保留分支兼容历史任务
        // 配置里的 'maoyan' 值（静默空实现），关键词供给由豆瓣多 tag + 内置经典片库承接
        detailOnlyLogger.trace('[MovieKeywordCollector] maoyan 源已下线，跳过')
        return []
      default:
        logError(`[MovieKeywordCollector] 未知来源: ${source}`)
        return []
    }
  }

  /**
   * 按指定豆瓣 tag 拉取电影/电视列表
   * tag → API type + tag 字符串映射见 DOUBAN_TAG_API_MAP
   */
  private async fetchDoubanByTag(tag: DoubanTag): Promise<MovieItem[]> {
    const mapping = DOUBAN_TAG_API_MAP[tag]
    const movies: MovieItem[] = []
    const apiUrl = `https://movie.douban.com/j/search_subjects?type=${mapping.type}&tag=${encodeURIComponent(mapping.tag)}&page_limit=50&page_start=0`

    try {
      const response = await requestWithTimeout(
        apiUrl,
        {
          headers: {
            'User-Agent': DESKTOP_UA,
            'Referer': 'https://movie.douban.com/'
          }
        },
        10000,
        this.fetchImpl
      )

      if (response.ok) {
        const data = await response.json() as any
        if (data?.subjects) {
          for (const item of data.subjects) {
            if (item.title) {
              movies.push({ title: item.title, source: `douban_${tag}` })
            }
          }
        }
      } else {
        detailOnlyLogger.trace(`[MovieKeywordCollector] 豆瓣 API HTTP ${response.status}`)
      }
    } catch (e: any) {
      logError(`[MovieKeywordCollector] 豆瓣 API 请求失败 (tag=${tag}): ${e?.message}`)
    }

    // API 失败回退到 HTML 抓取（仅解析正在上映的影片容器）
    if (movies.length === 0) {
      try {
        const htmlUrl = 'https://movie.douban.com/cinema/nowplaying/'
        const response = await requestWithTimeout(
          htmlUrl,
          { headers: { 'User-Agent': DESKTOP_UA } },
          10000,
          this.fetchImpl
        )

        if (response.ok) {
          const html = await response.text()
          // 仅匹配正在上映列表中的影片（<li class="list-item"> 容器内的 data-title 属性）
          const listItemRegex = /<li\s+class="list-item"[^>]*>[\s\S]*?<\/li>/g
          const listItems = html.match(listItemRegex) || []
          for (const item of listItems) {
            const titleMatch = item.match(/data-title="([^"]+)"/)
            if (titleMatch && titleMatch[1]) {
              const title = titleMatch[1].trim()
              if (title.length > 1 && title.length < 30) {
                movies.push({ title, source: 'douban_html' })
              }
            }
          }
        }
      } catch (e: any) {
        logError(`[MovieKeywordCollector] 豆瓣 HTML 请求失败: ${e?.message}`)
      }
    }

    return movies
  }

}