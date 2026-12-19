/**
 * ItemAutoMatchService - 条目自动匹配收录（2026-10-04）
 *
 * 需求：未匹配平台元数据的条目（matchStatus='pending'，从未搜索过）主动按标题关键词
 * 触发一次全平台搜索，命中即收录（升级/收编到 e: 平台条目），未命中标 notFound 不再重搜。
 * 管线即 2026-10-04 notFound 重匹配脚本（.temp/title-clean-rematch，66% 命中率）的产品化：
 * 清洗（cleanTitle.ts）→ metaMatchService.searchAll 全平台搜索 → 验收 → adoptExternalMatch 写库。
 *
 * 验收规则（重匹配迭代收紧后的口径）：归一化相等 或 互含（短侧 CJK≥3/拉丁≥4）且年份 ±1；
 * 残渣泛词黑名单；查询词门槛 ≥2 CJK 或 ≥4 拉丁；源优先级 tmdb > youku > bangumi（book: douban > googlebooks > bangumi，game/rawg 按类直取）。
 */
import { Op } from 'sequelize'
import ShareItem from '@/schema/share/ShareItem'
import { metaMatchService } from '@/service/Share/MetaMatchService'
import { shareItemService } from '@/service/Share/ItemService'
import { cleanTitle, normalizeMatchQuery } from './cleanTitle'
import { detailOnlyLogger } from '@/config/log4j'

import type { ItemKind } from '@/schema/share/ShareItem'
const AUTO_MATCH_KINDS = ['movie', 'tv', 'book', 'game'] as const satisfies readonly ItemKind[]
export interface AutoMatchSummary {
  scanned: number
  adopted: number
  missed: number
}

interface SearchCandidate {
  externalId: number
  source: string
  mediaType: string
  title: string
  originalTitle: string | null
  year: number | null
  posterPath: string | null
  overview: string
  voteAverage: number | null
  genres: string[]
}

/** 残渣/泛词黑名单（清洗后可能残留的题材词、标记词——作为查询词只会错配） */
const JUNK_QUERIES = new Set(['漫画', '搞笑', '韩剧', '美剧', '港剧', '日剧', '最新', '集完', '合集',
  '国语', '中字', '电影', '电视剧', '剧场版', '动漫', '动画', '全集', '完结', '连载', '高清', '影视', '资源'])

const norm = (s: string) =>
  String(s ?? '').toLowerCase().replace(/[\s:：,，.。!！?？'’"“”\-_～~｜|·]/g, '')

/** 查询词门槛：≥2 个 CJK 或 ≥4 个拉丁字母（纯数字/单字词/黑名单泛词不搜） */
function queryValid(q: string): boolean {
  const cjk = (q.match(/[\u4e00-\u9fff]/g) ?? []).length
  const latin = (q.match(/[A-Za-z]/g) ?? []).length
  if (JUNK_QUERIES.has(norm(q))) return false
  return cjk >= 2 || latin >= 4
}

/** 首 CJK 段（允许段内数字，剥首尾数字前缀——"904不死者之王"→"不死者之王"） */
function firstCjkSeg(main: string): string {
  for (const seg of main.split(/\s+/)) {
    const pure = seg.replace(/^[0-9]+|(?<=[^\d])[0-9]+$/g, '').replace(/[：:，,·]/g, '')
    if (/^[\u4e00-\u9fff]{2,12}$/.test(pure)) return pure
  }
  return ''
}

/** 无 CJK 时的首英文词兜底（Arabesque 1966 UHD → Arabesque） */
function firstLatinWord(main: string): string {
  if (/[\u4e00-\u9fff]/.test(main)) return ''
  for (const seg of main.split(/\s+/)) {
    if (/^[A-Za-z][A-Za-z'’&.:!-]{2,}$/.test(seg)) return seg
  }
  return ''
}

function acceptable(q: string, itemYear: number | null, cand: SearchCandidate): boolean {
  const nq = norm(q)
  const ct = norm(cand.title)
  const co = norm(cand.originalTitle ?? '')
  // game（RAWG）为英文库：中文查询无法比对标题，英文互含（≥4 拉丁）即可
  if (cand.source === 'game') {
    return !!co && nq.length >= 4 && (co.includes(nq) || nq.includes(co))
  }
  const exact = nq === ct || nq === co
  // 互含短侧门槛 CJK≥3 / 拉丁≥4（精确等值仍允许 ≥2，"风声"类两字片名）
  const hasCjk = /[\u4e00-\u9fff]/.test(nq)
  const minLen = hasCjk ? 3 : 4
  const shorter = Math.min(nq.length, ct.length)
  const contains =
    shorter >= minLen &&
    ((ct.length >= minLen && ct.includes(nq)) ||
      (!!co && co.length >= minLen && co.includes(nq)) ||
      (nq.length >= minLen && nq.includes(ct)))
  const yearOk = !(itemYear && cand.year && Math.abs(itemYear - cand.year) > 1)
  return (exact || contains) && yearOk
}

/** 源优先级（kind → 依次验收的候选源；2026-10-09 书籍接豆瓣——中文书覆盖天花板，bangumi 补漫画/轻小说） */
const SOURCE_ORDER: Record<string, string[]> = {
  movie: ['tmdb', 'douban', 'youku', 'bangumi', 'hongguo'],
  tv: ['tmdb', 'douban', 'youku', 'bangumi', 'hongguo'],
  book: ['douban', 'googlebooks', 'bangumi'],
  game: ['game']
}

export class ItemAutoMatchService {
  /** 搜索源整体不可达（本轮中断信号：WAN 抖动/代理故障是分钟级窗口，ride through 后下轮再来） */
  private static readonly SOURCES_DOWN = 'SOURCES_DOWN'

  /** 查询词序列：清洗主词 → 净化查询词/剥前缀变体 → 首 CJK 段 → 英文段 → 首英文词（去重、过门槛） */
  private buildQueries(item: { title: string }): string[] {
    const c = cleanTitle(item.title)
    const n = normalizeMatchQuery(item.title)
    return [
      ...new Set([
        c.main,
        n.query,
        n.prefixVariant,
        firstCjkSeg(c.main),
        firstCjkSeg(n.query),
        c.english,
        firstLatinWord(c.main)
      ])
    ].filter((q): q is string => Boolean(q) && queryValid(q))
  }

  private async searchAll(q: string): Promise<Record<string, { results: SearchCandidate[]; ok: boolean }>> {
    const result = await metaMatchService.searchAll(q)
    const out: Record<string, { results: SearchCandidate[]; ok: boolean }> = {}
    for (const [src, outcome] of Object.entries(result.sources)) {
      // 保留源级 outcome（含 ok/error 标志）——matchOne 的源可达判定与金丝雀都依赖它
      out[src] = {
        results: (outcome?.results ?? []) as unknown as SearchCandidate[],
        ok: outcome?.ok ?? false
      }
    }
    return out
  }

  /** 单条：按查询词序列搜索，命中即返回收录负载；源整体不可达抛 SOURCES_DOWN（上层中断整轮） */
  private async matchOne(item: { id: string; title: string; kind: string; seasonNumber: number }) {
    const c = cleanTitle(item.title)
    const queries = this.buildQueries(item)
    for (const q of queries) {
      let results: Record<string, { results: SearchCandidate[]; ok: boolean }>
      try {
        results = await this.searchAll(q)
      } catch {
        continue // 单查询失败（超时等）试下一个词
      }
      const anyOk = Object.values(results).some((o: any) => o?.ok === true)
      if (!anyOk) throw new Error(ItemAutoMatchService.SOURCES_DOWN)
      for (const src of SOURCE_ORDER[item.kind] ?? []) {
        for (const cand of results[src]?.results ?? []) {
          const typeMismatch =
            (item.kind === 'movie' && cand.mediaType !== 'movie') ||
            (item.kind === 'tv' && cand.mediaType !== 'tv')
          // 未命中前的占位条目类型可能被写成 movie；跨类型候选只在标题精确等值时放行，
          // 避免「电影占位 → 同名剧集」宽松互含误配。
          if (typeMismatch) {
            const nq = norm(q)
            const exact = nq === norm(cand.title) || nq === norm(cand.originalTitle ?? '')
            if (!exact) continue
          }
          if (acceptable(q, c.year, cand)) {
            return { hit: true as const, query: q, cand }
          }
        }
      }
    }
    return { hit: false as const }
  }

  /**
   * 批量执行：pending（从未搜索）+ 可匹配类型 → 搜索 → 命中收录 / 未命中标 notFound。
   * 标 notFound 的语义 = 「搜过一次没中」，cron 不会反复重搜；人工可在条目管理重置。
   * 前置金丝雀：搜索源全部不可达（WAN 抖动/代理故障）时本轮直接失败——条目保持 pending，
   * 决不能在搜索没真正发生的情况下把条目标成 notFound（2026-10-04 实测踩中：200 条误标已恢复）。
   * 并发道数（2026-10-04）：瓶颈是搜索网络 I/O 而非 CPU，多道 worker 并行——同 fileTree
   * 刷新任务的并发先例（1~8 道）；单条彼此独立（各自 pending→matched/notFound），写路径
   * findOrCreate/唯一键天然防重，不同 t: 条目不会互相踩
   */
  /**
   * 待匹配清单（2026-10-21 工作流原子化公开包装，runBatch 复用同口径）：
   * pending + 可匹配类型（AUTO_MATCH_KINDS）。
   */
  async listPendingItems(limit: number): Promise<Array<{ id: string; title: string; kind: string; seasonNumber: number }>> {
    return (await ShareItem.findAll({
      where: {
        matchStatus: 'pending',
        kind: { [Op.in]: [...AUTO_MATCH_KINDS] }
      },
      attributes: ['id', 'title', 'kind', 'seasonNumber'],
      order: [['createdAt', 'ASC']],
      limit: Math.max(1, limit),
      raw: true
    })) as any[]
  }

  /**
   * 单条匹配并落库（2026-10-21 工作流原子化抽出的公共方法，runBatch worker 复用）：
   * matchOne 搜索判定 → 命中 adoptExternalMatch 收录 / 未命中标 notFound（搜过一次不重搜）。
   * 搜索源全挂（SOURCES_DOWN）原样上抛——调用方决定中断语义，这里不吞。
   */
  async matchAndAdopt(item: { id: string; title: string; kind: string; seasonNumber: number }): Promise<{
    hit: boolean
    source?: string
    externalId?: number
    metaTitle?: string
  }> {
    const r = await this.matchOne(item)
    if (r.hit) {
      const m = (r as any).cand as SearchCandidate
      await shareItemService.adoptExternalMatch(String(item.id), {
        externalSource: m.source,
        externalId: m.externalId,
        title: m.title,
        originalTitle: m.originalTitle,
        year: m.year,
        posterPath: m.posterPath,
        overview: m.overview,
        voteAverage: m.voteAverage,
        genres: m.genres,
        kind: m.mediaType
      })
      return { hit: true, source: m.source, externalId: m.externalId, metaTitle: m.title }
    }
    await ShareItem.update(
      { matchStatus: 'notFound' },
      { where: { id: String(item.id), matchStatus: 'pending' } }
    )
    return { hit: false }
  }

  async runBatch(batchSize: number, concurrency = 4): Promise<AutoMatchSummary> {
    // 金丝雀 + 60s 重试 ×5：ride through 分钟级 WAN 抖动窗口（实测抖动周期约 1 分钟）
    let canaryOk = false
    for (let attempt = 1; attempt <= 5 && !canaryOk; attempt++) {
      const canary = await this.searchAll('复仇者联盟')
      canaryOk = Object.values(canary).some((o: any) => o?.ok === true)
      if (!canaryOk && attempt < 5) {
        detailOnlyLogger.warn(`[ItemAutoMatch] 金丝雀第 ${attempt}/5 次失败（搜索源不可达），60s 后重试`)
        await new Promise((s) => setTimeout(s, 60000))
      }
    }
    if (!canaryOk) {
      throw new Error('搜索源全部不可达（金丝雀 5 次重试后仍失败），本轮自动匹配跳过（条目保持 pending）')
    }

    const items = (await ShareItem.findAll({
      where: {
        matchStatus: 'pending',
        kind: { [Op.in]: [...AUTO_MATCH_KINDS] }
      },
      attributes: ['id', 'title', 'kind', 'seasonNumber'],
      order: [['createdAt', 'ASC']],
      limit: Math.max(1, batchSize),
      raw: true
    })) as any[]

    const summary: AutoMatchSummary = { scanned: 0, adopted: 0, missed: 0 }
    if (!items.length) return summary

    // 运行中源全挂 → 置中断标记，所有 worker 收尾（已处理的保留，未处理的留 pending）
    let abort = false
    let cursor = 0
    const lanes = Math.min(Math.max(1, concurrency), items.length)
    const worker = async () => {
      while (cursor < items.length && !abort) {
        const it = items[cursor++]
        try {
          const r = await this.matchAndAdopt(it)
          summary.scanned++
          if (r.hit) {
            summary.adopted++
            detailOnlyLogger.info(`[ItemAutoMatch] ✓ ${it.kind} "${it.title.slice(0, 24)}" → ${r.source}:${r.externalId} ${r.metaTitle}`)
          } else {
            summary.missed++
          }
        } catch (e) {
          if ((e as Error).message === ItemAutoMatchService.SOURCES_DOWN) {
            abort = true
            detailOnlyLogger.warn('[ItemAutoMatch] 运行中搜索源不可达，中断本轮（未处理条目保持 pending）')
            return
          }
          // 单条失败（网络抖动等）不影响整批，留在 pending 下轮重试
          summary.scanned++
          detailOnlyLogger.warn(`[ItemAutoMatch] 单条失败 "${String(it.title).slice(0, 24)}": ${(e as Error).message}`)
        }
      }
    }
    await Promise.all(Array.from({ length: lanes }, () => worker()))
    if (abort) {
      throw new Error(`搜索源运行中不可达，本轮中断：已处理 ${summary.scanned} 条（收录 ${summary.adopted}），其余保持 pending 待下轮`)
    }
    return summary
  }
}

export const itemAutoMatchService = new ItemAutoMatchService()
