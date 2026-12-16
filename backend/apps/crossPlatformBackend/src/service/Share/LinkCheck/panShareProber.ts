/**
 * 分享标题决策模块 + 探测入口兼容层
 *
 * 2026-09-06 重构：平台探测实现（夸克/阿里/百度 API 级 + HTML 文案兜底）
 * 全部迁至 platformProbers/（每平台一个模块，注册表分发，见 ./platformProbers/index.ts）。
 * 本文件保留标题决策（decideShareTitle 等）并 re-export probeShare 维持既有导入路径：
 * - PanCrawlService / TmdbMetaService 从这里导入 probeShare
 * - stripReleaseNoise 仍由 TmdbMetaService 提供给平台探测器复用
 */

import { stripReleaseNoise } from '@/service/Share/TmdbMetaService'

export { probeShare } from './platformProbers'
export type { ProbeShareOptions, ProbeShareResult } from './platformProbers'

// ---------- 标题决策（白名单启发式，2026-09-02 .temp/repair-share-title.ts 全量回填实战验证） ----------

export interface TitleDecisionInput {
  /** 爬取时的搜索词（"纸钞屋 百度网盘"），从中取首段作为关键词 */
  searchQuery: string | null
  /** 平台侧真实分享标题（probeShare.title） */
  realTitle: string | null
  /** 树根 + 一级目录/文件名（第三证据源，realTitle 是骨架时树名更可信） */
  treeRootNames: string[]
  /** 现存 title（回填场景；新爬取传 null） */
  currentTitle?: string | null
  /** TMDB 元数据（V2 决策：官方标题做锚点，防同名/合集资源偏移） */
  tmdb?: { title: string; originalTitle: string | null; notFound?: boolean } | null
}

export interface TitleDecision {
  /** 最终落库 title */
  title: string
  /** 采用了哪个证据：真实标题 / 树名 / 搜索标题 / 搜索关键词 / 保留原值 */
  source: 'real-title' | 'real-tree' | 'snippet-title' | 'keyword' | 'keep-current'
  reason: string
}

/** searchQuery → 首个有效 token（按空白/中文标点切分）；空返回 null */
function extractKeyword(searchQuery: string | null | undefined): string | null {
  if (!searchQuery) return null
  const cleaned = searchQuery.replace(/[\s\u3000]+/g, ' ').trim()
  if (!cleaned) return null
  const first = cleaned.split(/[\s\u3000,，.。;；]/)[0]?.trim()
  return first || null
}

/** 去标点 + 小写后的 substring 匹配（"纸钞屋（全集）" 含 "纸钞屋"） */
function looseContains(haystack: string, needle: string): boolean {
  if (!haystack || !needle) return false
  const h = haystack.replace(/[\s\u3000\p{P}]+/gu, '').toLowerCase()
  const n = needle.replace(/[\s\u3000\p{P}]+/gu, '').toLowerCase()
  return !!n && h.includes(n)
}

/**
 * 标题决策 V2（2026-09-04 回迁 demo decideTitleV2）：
 * - 有 TMDB 元数据时：官方标题（中文名/原名）做锚点，realTitle / 树名 / snippet 标题
 *   须与官方标题一致才采信，否则一律退回搜索关键词——修复旧 looseContains
 *   "资源文件名碰巧含片名（同名/合集）导致 title 偏移大" 的问题
 * - 无 TMDB / TMDB 未命中：降级旧逻辑（realTitle/树名含关键词即采信）
 */
export function decideShareTitle(input: TitleDecisionInput): TitleDecision {
  const { realTitle, treeRootNames, currentTitle, tmdb } = input
  const keyword = extractKeyword(input.searchQuery)

  // 无搜索词 → 无从校验，保留原值（.temp 同款保守行为）
  if (!keyword) {
    return { title: currentTitle ?? '', source: 'keep-current', reason: '搜索词为空，保留原 title' }
  }

  // 关键词过短（单字）时 substring 误判率高：退用整个 searchQuery 做匹配与兜底
  const matchKey = keyword.length >= 2 ? keyword : input.searchQuery!.trim()
  const fallbackTitle = keyword.length >= 2 ? keyword : input.searchQuery!.trim()

  // V2：TMDB 官方标题锚点（防偏移）
  if (tmdb && !tmdb.notFound) {
    const official = [tmdb.title, tmdb.originalTitle].filter(Boolean).map(t => cleanTitleForMatch(t))
    const matchesOfficial = (v: string | null | undefined): boolean =>
      !!v && official.includes(cleanTitleForMatch(v))

    if (matchesOfficial(realTitle)) {
      return { title: tmdb.title, source: 'real-title', reason: `平台标题与 TMDB 官方标题一致` }
    }
    const treeHit = treeRootNames.find(n => matchesOfficial(n))
    if (treeHit) {
      return { title: tmdb.title, source: 'real-tree', reason: `树名「${treeHit.trim().slice(0, 30)}」与 TMDB 官方标题一致` }
    }
    if (matchesOfficial(currentTitle)) {
      return { title: tmdb.title, source: 'snippet-title', reason: `搜索标题与 TMDB 官方标题一致` }
    }
    return { title: fallbackTitle, source: 'keyword', reason: `各来源标题均与 TMDB 官方标题不符，兜底搜索词「${fallbackTitle}」` }
  }

  // 降级（无 TMDB）：旧 looseContains 逻辑
  if (realTitle && realTitle.trim()) {
    if (looseContains(realTitle, matchKey)) {
      return { title: realTitle.trim(), source: 'real-title', reason: `真实标题含关键词「${matchKey}」` }
    }
  }

  // 树名兜底（realTitle 缺失或是骨架时，一级目录名常是资源名）
  const treeHit = treeRootNames.find(name => name && looseContains(name, matchKey))
  if (treeHit) {
    return { title: treeHit.trim(), source: 'real-tree', reason: `树名「${treeHit.trim().slice(0, 30)}」含关键词「${matchKey}」` }
  }

  // 关键词兜底（比 SERP searchTitle 可信：来自片库/豆瓣）
  return { title: fallbackTitle, source: 'keyword', reason: `平台标题不含关键词，兜底用搜索词「${fallbackTitle}」` }
}

/** 匹配用标题清洗：共享噪声剥离（TmdbMetaService.stripReleaseNoise）+ 去标点 + 小写 */
function cleanTitleForMatch(raw: string): string {
  return stripReleaseNoise(raw)
    .replace(/[\s\u3000\p{P}]+/gu, '')
    .toLowerCase()
    .trim()
}
