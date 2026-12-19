/**
 * MetaEnrich 刮削服务（2026-10-10，aliyunpanshare 导入配套）
 *
 * 用户需求：根据资源文件树自动识别内容类型，走不同的接口去刮削——
 *   树以 pdf/epub 等文档为主 → Google Books → 豆瓣（书籍源链）
 *   影视树 → 树×TMDB 别名池置信匹配（matchTitle）→ 标题搜 TMDB → 优酷（国内免登录影视源）
 *   影视未命中且树/标题含日文 → Bangumi（动画番剧特征强信号，防国产剧误配）
 *
 * 队列：findUnmatchedWithTree（metaMatchStatus='unmatched' + hasTree 生成列 + 非失效链）
 * 与建树队列（treeRefresh）天然流水线衔接：树建完即入本队列。
 * 不打网盘接口（树/标题全用库内数据），外部请求只有元数据源，防风控面最小化。
 *
 * 写回纪律：tmdbMeta + metaMatchStatus 双写（metaMatchStatusOf 唯一派生口径），
 * 写后 syncShareItems 镜像主绑定行（与 enrichShareLazy/manualBind 对称，漏写首页不可见）。
 */
import ShareRepository from '@/repository/ShareRepository'
import { getMetaProvider, type SearchableMetaSource } from '@/service/Share/MetaProvider'
import { matchTitle } from '@/service/PanCrawl/search/titleMatcher'
import { tmdbMetaService } from '@/service/Share/TmdbMetaService'
import { shareItemService } from '@/service/Share/ItemService'
import type { FileTreeNode, MetaMatchStatus, TmdbMetaColumn } from '@/schema/share/Share'
import { metaMatchStatusOf } from '@/schema/share/Share'
import { detailOnlyLogger } from '@/config/log4j'
import { createShareMetaEnrichEventKey } from '@/realtime/eventKey'
import { SequentialItemJob, type JobState } from '../shared/SequentialItemJob'
import { isBookLikeTitle, cleanBookQuery } from './bookTitle'
import { normalizeMatchQuery } from '@/service/Share/ItemAutoMatchService/cleanTitle'

// 书籍形态判定/查询清洗的纯函数实现在独立模块（零 DB/网络依赖）；
// 存量脚本可直接 import '@/service/Share/MetaEnrichService/bookTitle' 轻量路径，
// 不经本文件的 Sequelize / ShareRepository 依赖图。此处再导出保持既有调用方兼容。
export { isBookLikeTitle, cleanBookQuery, inferBookByTitle, cleanBookQueryTitle } from './bookTitle'

/** 树内容类型 */
type TreeKind = 'book' | 'video' | 'unknown'

interface MetaEnrichJobState extends JobState {
  matched: number
  notFound: number
  failed: number
  bySource: Record<string, number>
}

/** 单条刮削结果（progress 事件负载） */
export interface MetaEnrichItemResult {
  id: string
  title: string
  kind: TreeKind
  /** matched=命中来源 / not_found=全部源查无 / failed=异常 */
  outcome: 'matched' | 'not_found' | 'failed'
  source: SearchableMetaSource | null
  metaTitle: string | null
  reason: string
}

// ---- 树内容类型判定 ----

const BOOK_EXTS = new Set(['pdf', 'epub', 'mobi', 'azw3', 'azw', 'djvu', 'doc', 'docx'])
const VIDEO_EXTS = new Set([
  'mp4', 'mkv', 'avi', 'ts', 'rmvb', 'wmv', 'mov', 'flv', 'webm', 'm4v', 'mpg', 'mpeg', 'vob', '3gp', 'm2ts'
])
/** 节点遍历上限（防超大树拖垮分类） */
const CLASSIFY_NODE_CAP = 400
/** 日文字符（假名）——Bangumi 路由强信号 */
const JAPANESE_RE = /[\u3040-\u30ff]/

/** 文件扩展名统计（文件节点计数，目录只下行） */
function collectFileExts(node: FileTreeNode | null | undefined, counts: { book: number; video: number; other: number }, visited: { n: number }): void {
  if (!node || visited.n >= CLASSIFY_NODE_CAP) return
  visited.n += 1
  if (node.type === 'file') {
    const dot = String(node.name || '').lastIndexOf('.')
    const ext = dot >= 0 ? String(node.name).slice(dot + 1).toLowerCase() : ''
    if (BOOK_EXTS.has(ext)) counts.book += 1
    else if (VIDEO_EXTS.has(ext)) counts.video += 1
    else counts.other += 1
    return
  }
  for (const child of node.children ?? []) collectFileExts(child, counts, visited)
}

/** 树 → 内容类型：文档主导=book，视频达阈值=video，其余 unknown */
export function classifyTree(tree: FileTreeNode | null | undefined): TreeKind {
  if (!tree) return 'unknown'
  const counts = { book: 0, video: 0, other: 0 }
  collectFileExts(tree, counts, { n: 0 })
  const total = counts.book + counts.video + counts.other
  if (total === 0) return 'unknown'
  if (counts.book / total >= 0.6) return 'book'
  if (counts.video / total >= 0.3) return 'video'
  return 'unknown'
}

/** 树/标题是否含日文（Bangumi 路由强信号） */
function hasJapaneseSignal(tree: FileTreeNode | null | undefined, title: string): boolean {
  if (JAPANESE_RE.test(title || '')) return true
  if (tree) {
    const root = String(tree.name || '')
    const level1 = (tree.children ?? []).slice(0, 10).map(c => String(c.name || '')).join(' ')
    if (JAPANESE_RE.test(root) || JAPANESE_RE.test(level1)) return true
  }
  return false
}

export interface MetaEnrichInput {
  /** 每批定量条数（默认 200，上限 1000） */
  limit?: number
  /** 触发人（消息盒子回执投递目标；cron 触发不传） */
  userId?: string
}

export interface MetaEnrichJobStart {
  /** 空 jobId = 队列空，未启动任务 */
  jobId: string
  total: number
  reused: boolean
}

const NOT_FOUND_RETRY_NOTE = 'metaEnrich 全源查无'

export default class MetaEnrichService extends SequentialItemJob<MetaEnrichJobState> {
  private shareRepo = new ShareRepository()

  protected readonly logTag = '[MetaEnrich]'
  protected readonly eventKey = createShareMetaEnrichEventKey
  /** 条目间隔防源风控（与树刷新/链检一致的 800ms） */
  protected readonly intervalMs = 800

  protected initState(total: number): Omit<MetaEnrichJobState, 'jobId' | 'status'> {
    return { total, done: 0, matched: 0, notFound: 0, failed: 0, bySource: {} }
  }

  protected finishedPayload(state: MetaEnrichJobState): Record<string, unknown> {
    return { total: state.total, matched: state.matched, notFound: state.notFound, failed: state.failed, bySource: state.bySource }
  }

  protected finishedMessage(state: MetaEnrichJobState) {
    const summary = `共 ${state.total} 条：命中 ${state.matched} / 查无 ${state.notFound} / 失败 ${state.failed}`
    if (state.errorMessage) {
      return { level: 'error' as const, title: '刮削任务异常中断', content: `${summary}；中断原因：${state.errorMessage}` }
    }
    const level = state.failed > 0 ? ('warning' as const) : ('success' as const)
    return { level, title: '资源刮削任务完成', content: summary }
  }

  /** 启动刮削批次：全局单任务锁（与树刷新/TMDB 富化互斥由各自基类承担，本服务独立锁） */
  async startJob(input: MetaEnrichInput): Promise<MetaEnrichJobStart> {
    if (this.isRunning()) return this.onConflictRunning() as MetaEnrichJobStart

    const limit = Math.min(1000, Math.max(1, Math.floor(Number(input.limit) || 200)))
    const rows = (await this.shareRepo.findUnmatchedWithTree(limit)) as Array<{
      id: string
      title: string
      platform: string
      url: string
      fileTree: { tree?: FileTreeNode | null } | null
    }>
    if (rows.length === 0) return { jobId: '', total: 0, reused: false }

    const job = this.startLocked(
      rows.length,
      input.userId ? { userId: input.userId, type: 'meta-enrich', label: '资源刮削' } : undefined
    )
    this.guard(job, () => this.runJob(job, rows))
    return { jobId: job.jobId, total: job.total, reused: false }
  }

  /** 队列余量（管理端/测试脚本用） */
  async countQueue(): Promise<number> {
    return this.shareRepo.countUnmatchedWithTree()
  }

  private async runJob(
    job: MetaEnrichJobState,
    rows: Array<{ id: string; title: string; platform: string; url: string; fileTree: { tree?: FileTreeNode | null } | null }>
  ): Promise<void> {
    for (const row of rows) {
      const tree = row.fileTree?.tree ?? null
      const kind = classifyTree(tree)
      let item: MetaEnrichItemResult
      try {
        const outcome = await this.enrichOne(row.id, row.title, tree, kind)
        item = { id: row.id, title: row.title, kind, ...outcome }
      } catch (err: any) {
        item = { id: row.id, title: row.title, kind, outcome: 'failed', source: null, metaTitle: null, reason: `刮削异常: ${err?.message || err}`.slice(0, 160) }
        job.failed += 1
      }

      if (item.outcome === 'matched') job.matched += 1
      else if (item.outcome === 'not_found') job.notFound += 1
      else job.failed += 1
      if (item.source) job.bySource[item.source] = (job.bySource[item.source] ?? 0) + 1

      job.done += 1
      // 逐条进度走 debug：appender 不入库（批期一天 3w+ 行），detail.log 文件保留
      detailOnlyLogger.debug(
        `${this.logTag} [${job.done}/${job.total}] id=${row.id.slice(0, 8)} kind=${item.kind} outcome=${item.outcome} source=${item.source ?? '-'} → ${item.metaTitle ?? item.reason?.slice(0, 60) ?? ''}`
      )
      await this.publishProgress(job, {
        jobId: job.jobId,
        current: job.done,
        total: job.total,
        item,
        summary: { matched: job.matched, notFound: job.notFound, failed: job.failed }
      })
    }

    detailOnlyLogger.info(
      `${this.logTag} 批次完成 jobId=${job.jobId} 共 ${job.total} 条：命中 ${job.matched} / 查无 ${job.notFound} / 失败 ${job.failed}（bySource=${JSON.stringify(job.bySource)}）`
    )
    await this.publishFinished(job)
  }

  /**
   * 单条刮削：按树类型路由多源，命中即写（matched），全源查无写 not_found，异常上抛计 failed。
   * 返回 outcome + 命中来源 + 命中标题（供进度展示与统计）。
   */
  /**
   * 富化队列（2026-10-21 工作流原子化公开包装，startJob 复用同口径）：
   * 有树且未匹配的平台条目，limit 上限 1000。
   */
  async listEnrichQueue(limit: number): Promise<Array<{ id: string; title: string; platform: string; url: string; fileTree: { tree?: FileTreeNode | null } | null }>> {
    return (await this.shareRepo.findUnmatchedWithTree(Math.min(1000, Math.max(1, Math.floor(Number(limit) || 200))))) as Array<{
      id: string
      title: string
      platform: string
      url: string
      fileTree: { tree?: FileTreeNode | null } | null
    }>
  }

  /**
   * 单条刮削入口（2026-10-21 工作流原子化公开包装）：row（富化队列项）→ classifyTree → enrichOne。
   */
  async enrichTarget(row: { id: string; title: string; fileTree: { tree?: FileTreeNode | null } | null }): Promise<{
    outcome: 'matched' | 'not_found' | 'failed'
    source: SearchableMetaSource | null
    metaTitle: string | null
    reason: string
  }> {
    const tree = row.fileTree?.tree ?? null
    const kind = classifyTree(tree)
    return this.enrichOne(row.id, row.title, tree, kind)
  }

  /**
   * 单条刮削（2026-10-21 工作流原子化：去 job 参数解耦，bySource 计数移交调用方）。
   * 流程：树×TMDB 别名池 → TMDB 标题搜索 → 类型路由源链（googlebooks/douban/bangumi/youku）。
   */
  async enrichOne(
    id: string,
    title: string,
    tree: FileTreeNode | null,
    kind: TreeKind
  ): Promise<{ outcome: 'matched' | 'not_found'; source: SearchableMetaSource | null; metaTitle: string | null; reason: string }> {
    const query = normalizeMatchQuery(title).query || (title || '').trim()
    // ① 影视树：树×TMDB 别名池置信匹配（最强信号，优先于一切标题搜索）
    if (kind !== 'book') {
      const matched = await matchTitle({ tree, realTitle: null, fallbackTitle: query }).catch(() => null)
      if (matched?.matched && matched.meta) {
        await this.writeBack(id, matched.meta)
        return { outcome: 'matched', source: 'tmdb', metaTitle: matched.meta.title, reason: '树×别名池置信匹配' }
      }
    }

    // ② 类型路由的源链（依次尝试，命中即写）
    // TMDB 标题搜索走 enrichByTitle（进程内 LRU + tmdb_meta_cache 持久缓存 + 首选相似度守卫，
    // 优于裸 provider.search）；notFound 形态返回视为未命中继续链
    if (kind !== 'book') {
      const tmdbMeta = await tmdbMetaService.enrichByTitle(query)
      if (!tmdbMeta.notFound) {
        await this.writeBack(id, tmdbMeta)
        return { outcome: 'matched', source: 'tmdb', metaTitle: tmdbMeta.title, reason: 'TMDB 标题搜索命中' }
      }
    }

    const chain: SearchableMetaSource[] = []
    if (kind === 'book') chain.push('googlebooks', 'douban')
    if (kind !== 'book' && hasJapaneseSignal(tree, query)) chain.push('bangumi')
    if (kind !== 'book') chain.push('douban') // 豆瓣影视：中文片名/演员/语言覆盖最好（2026-12-10 接入真 ID + 详情）
    if (kind !== 'book') chain.push('youku')
    if (kind !== 'book') chain.push('hongguo') // 红果短剧：国内短剧标题覆盖兜底

    for (const source of chain) {
      try {
        const meta = await this.searchAndFetch(source, query, 'film')
        if (meta) {
          await this.writeBack(id, meta)
          return { outcome: 'matched', source, metaTitle: meta.title, reason: `${source} 命中` }
        }
      } catch (err: any) {
        // 单源异常（网络/风控）跳过该源继续链上下一源——源不可用 ≠ 查无
        detailOnlyLogger.warn(`${this.logTag} 源 ${source} 异常跳过: ${err?.message?.slice(0, 80)}`)
      }
    }

    // ③ 全源查无 → notFound 占位（防反复空查，语义与 enrichByTitle 一致）
    const notFoundMeta = this.buildNotFoundMeta(query, kind)
    await this.writeBack(id, notFoundMeta)
    return { outcome: 'not_found', source: null, metaTitle: null, reason: NOT_FOUND_RETRY_NOTE }
  }

  /**
   * 入库兜底富化分流（2026-12-02 电子书误走 TMDB 修复）：
   * 书名号+电子书格式形态 / 文档主导文件树 → googlebooks → douban 多源刮削；
   * 影视仍走 TMDB enrichByTitle（行为不变）。单源异常吞掉继续下一源，
   * 全源查无写 notFound 占位（与 enrichByTitle 同形态），绝不阻塞 share 入库。
   */
  async enrichForIngest(
    keyword: string,
    tree: FileTreeNode | null = null
  ): Promise<{
    meta: TmdbMetaColumn
    route: 'book' | 'tmdb'
    source: SearchableMetaSource | null
  }> {
    if (!isBookLikeTitle(keyword) && classifyTree(tree) !== 'book') {
      const tmdbMeta = await tmdbMetaService.enrichByTitle(keyword)
      if (!tmdbMeta.notFound) return { meta: tmdbMeta, route: 'tmdb', source: 'tmdb' }

      const query = normalizeMatchQuery(keyword).query
      for (const source of ['douban', 'youku', 'hongguo'] as const) {
        try {
          const meta = await this.searchAndFetch(source, query, 'film')
          if (meta) {
            detailOnlyLogger.trace(`${this.logTag} 入库影视多源命中: ${source} query=${query}`)
            return { meta, route: 'tmdb', source }
          }
        } catch (err: any) {
          detailOnlyLogger.warn(`${this.logTag} 入库影视源 ${source} 异常跳过: ${err?.message?.slice(0, 80)}`)
        }
      }
      return { meta: tmdbMeta, route: 'tmdb', source: null }
    }

    const query = cleanBookQuery(keyword)
    for (const source of ['googlebooks', 'douban'] as const) {
      try {
        const meta = await this.searchAndFetch(source, query, 'book')
        if (meta) {
          detailOnlyLogger.trace(`${this.logTag} 入库书籍刮削命中: ${source} query=${query}`)
          return { meta, route: 'book', source }
        }
      } catch (err: any) {
        detailOnlyLogger.warn(`${this.logTag} 入库书籍刮削源 ${source} 异常跳过: ${err?.message?.slice(0, 80)}`)
      }
    }
    return { meta: this.buildNotFoundMeta(keyword, 'book'), route: 'book', source: null }
  }

  /**
   * 单源搜索取首个结果详情；无结果返回 null（区别于异常上抛）
   *
   * 2026-12-10 豆瓣重构：douban 现在影视/书籍双端点，搜索类型必须由调用方声明——
   * 否则书籍链会用 douban 的 'multi'（实际走影视 suggest）拿到电影，再按 mediaType 过滤成空。
   * kind='book' → 搜 book 端点、只取 book 结果；kind='film' → 搜 multi、只取非 book 结果。
   */
  private async searchAndFetch(source: SearchableMetaSource, title: string, kind: 'book' | 'film'): Promise<TmdbMetaColumn | null> {
    if (!title) return null
    const provider = getMetaProvider(source)
    const result = await provider.search(title, kind === 'book' ? 'book' : 'multi', 1)
    const first = result.results.find(r => (kind === 'book' ? r.mediaType === 'book' : r.mediaType !== 'book'))
    if (!first) return null
    return provider.fetchDetail(first.externalId, first.mediaType)
  }

  /** 写回 tmdbMeta + metaMatchStatus 双写 + 主绑定镜像行（与既有 9 处写点纪律一致） */
  private async writeBack(id: string, meta: TmdbMetaColumn): Promise<void> {
    const status: MetaMatchStatus = metaMatchStatusOf(meta)
    await this.shareRepo.update(id, { tmdbMeta: meta, metaMatchStatus: status })
    await shareItemService.syncShareItems(id, meta, [])
  }

  /**
   * 全源查无占位（形态与 enrichByTitle 的 notFound 对齐；retrievedAt 供 notFound 过期重查）
   *
   * 2026-12-09 语义修复：此前硬编码 mediaType='movie' + source='tmdb'，一本电子书查无会被
   * 记成「电影 / TMDB 查无」，后续条目自动匹配还会按 movie 的源顺序拿书名去搜影视库。
   * 现在按树形态落类型：书籍树 → mediaType='book'（source 留空，不冒充 TMDB）；
   * 影视/未知 → 维持 mediaType='movie' + source='tmdb'（历史口径不变，避免影响既有消费方）。
   */
  private buildNotFoundMeta(title: string, kind: TreeKind = 'unknown'): TmdbMetaColumn {
    const isBook = kind === 'book'
    return {
      tmdbId: 0,
      source: isBook ? undefined : 'tmdb',
      mediaType: isBook ? 'book' : 'movie',
      title: title || '(未命名)',
      originalTitle: null,
      releaseDate: null,
      year: null,
      posterPath: null,
      backdropPath: null,
      overview: '',
      voteAverage: null,
      genres: [],
      notFound: true,
      retrievedAt: new Date().toISOString()
    }
  }
}

export const metaEnrichService = new MetaEnrichService()
