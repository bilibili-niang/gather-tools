/**
 * TmdbMeta Service - TMDB 影视元数据富化
 *
 * 背景：2026-09-03 标题富化。share.title 查 TMDB（/3/search/movie + /3/search/tv）
 * 拿海报/简介/评分/类型，落 share.tmdbMeta（JSON 列，见 schema TmdbMetaColumn）。
 *
 * 网络方案（同 .temp/tmdb-demo/tmdb-demo.ts，已验证）：本机 DNS 解析 api.themoviedb.org
 * 被污染，用 CloudFront 固定 IP 直连（servername/Host 头保持域名，TLS 校验正常）；
 * 固定 IP 失败时回退一次常规 DNS 请求（生产腾讯云出口 DNS 正常）。
 * 凭据：cron_config 表 tmdb_config 键（单一数据源，无 env/文件兜底——项目规则 CLAUDE.md §6），
 * 经 /admin/share/tmdb-config 接口读写；fixedIp 失效时接口换新即可，无需改代码。
 */

import https from 'node:https'
import { } from 'node:crypto'
import pRetry from 'p-retry'
import { detailOnlyLogger } from '@/config/log4j'
import { metaCacheService, metaCacheKeys } from '@/service/Share/MetaCacheService'
import { BusinessError } from '@behind/utils'
import CronConfigRepository from '@/repository/CronConfigRepository'
import ShareRepository from '@/repository/ShareRepository'
import { metaMatchStatusOf, type TmdbMetaColumn } from '@/schema/share/Share'
import { probeShare } from '@/service/Share/LinkCheck/panShareProber'
import { cleanName, dice, matchTitle } from '@/service/PanCrawl/search/titleMatcher'
import { normalizeMatchQuery } from '@/service/Share/ItemAutoMatchService/cleanTitle'
import { LINK_STATUS, NOT_FOUND_RETRY_MS } from '@/config/shareEnums'
import { createShareTmdbEnrichEventKey } from '@/realtime/eventKey'
import { SequentialItemJob, type JobStart, type JobState } from '../shared/SequentialItemJob'
import { filmService } from '@/service/Share/FilmService'
import { shareItemService } from '@/service/Share/ItemService'

const HOST = 'api.themoviedb.org'
/** cron_config 表的 TMDB 配置键 */
const CONFIG_KEY = 'tmdb_config'
/** 配置内存缓存时长（tmdbGet 高频读，避免每次打 DB） */
const CONFIG_CACHE_MS = 5 * 60 * 1000
/** 瞬时失败负缓存时长：TMDB/DB 故障期同标题 5 分钟内不重试（防每 PV 重打满额超时） */
const FAIL_RETRY_MS = 5 * 60 * 1000
/** 批量富化连续失败早停阈值（TMDB 宕机时快速返回而非拖满 limit×30s） */
const BATCH_EARLY_STOP = 3
/** 单条富化整体超时 */
const REQUEST_TIMEOUT_MS = 15000

/** TMDB doRequest 错误是否 4xx（错误消息带 `TMDB <status>:` 前缀；4xx 鉴权/参数错重试无意义） */
function isTmdb4xxError(e: unknown): boolean {
  const m = /^TMDB (\d{3}):/.exec(e instanceof Error ? e.message : '')
  if (!m) return false
  const status = Number(m[1])
  return status >= 400 && status < 500
}

/** tmdb_config 键的 JSON 结构 */
export interface TmdbConfig {
  /** v4 Bearer 访问令牌（主凭据，Authorization 头消费） */
  accessToken: string
  /** v3 API 密钥（备用，当前无消费方） */
  apiKey?: string
  /** CloudFront 固定直连 IP（本机 DNS 污染 workaround；缺失则直接走域名 DNS，生产不需要） */
  fixedIp?: string
}

/**
 * 剥「｜尾巴」+ 分辨率/来源噪声词（TMDB 查询净化与标题比对匹配的共享段，
 * 2026-09-04 抽出：原在 cleanTitle 与 panShareProber.cleanTitleForMatch 各复制一份靠人肉同步）
 */
export function stripReleaseNoise(raw: string): string {
  return raw
    .split('｜')[0]
    .replace(/[[【(（]?\s*(4K|8K|2K|1080[Pp]|720[Pp]|2160[Pp]|60帧|蓝光|高清|超清|中字|双语|特效字幕?|无水印|完整版|全集|网盘)\s*[\]】)）]?/g, ' ')
}

/** 标题净化：剥噪声后压缩空白，提高 TMDB 搜索命中率 */
function cleanTitle(raw: string): string {
  return stripReleaseNoise(raw).replace(/\s{2,}/g, ' ').trim()
}

export interface TmdbSearchItem {
  id: number
  title?: string
  name?: string
  original_title?: string
  original_name?: string
  popularity?: number
  vote_average?: number
  release_date?: string
  first_air_date?: string
}

import { tmdbDetailAppendParams, tmdbDetailToMeta, type TmdbDetail } from './mapping'
export { tmdbDetailAppendParams, tmdbDetailToMeta }
export type { TmdbDetail }


/** 按 IDs 富化任务内部状态 */
interface TmdbEnrichJobState extends JobState {
  enriched: number
  notFound: number
  failed: number
}

/**
 * 查询词有效性闸门（导出便于单测；2026-12-08 盲区试刮 19 条错配教训）。
 *
 * 背景：`deriveTitleVariants` 会生成「圣诞特别篇」「韩剧」「【PC」「中文版」这类垃圾变体，
 * 清洗后是空串或纯泛词，旧守卫 `if (!q) return item` 直接放行 + 双向包含让泛词命中热门影视
 * （「韩剧」→生活不是韩剧、「特别篇」→呼叫助产士圣诞特别篇），实测错配 10 条。
 * 闸门只拒「清洗后无有效作品名」的查询，正常短标题（黑镜/黄海/手机）含有效汉字照常放行。
 *
 * 判据（保守，token 级而非子串）：至少一个 token 不在泛词表且含 ≥2 汉字或 ≥4 位拉丁/数字。
 * 强非影视描述词（公开课/激活版等）无论搭配什么都不可能是影视搜索词，直接拒。
 */
const GENERIC_QUERY_TOKENS = new Set([
  // 媒体分类泛词（单独出现时不是作品名）
  '韩剧', '美剧', '英剧', '日剧', '泰剧', '港剧', '台剧', '国剧', '国产剧',
  '国漫', '日漫', '美漫', '动漫', '漫画', '动画', '电影', '电视剧', '剧集', '综艺', '纪录片', '影视', '影片', '短剧',
  // 季集/描述残留（cleanName 未剥干净的残渣）
  '全', '季', '全集', '季全集', '特别篇', '特辑', '圣诞', '番外', '花絮', '预告', '正片',
  // 资源/平台词
  '中文版', '合集', '系列', '资料大全', '公开课', '分享', '更新', '今日', 'pc', 'app', 'tv版'
])
const NON_FILM_QUERY_HINT = /公开课|资料大全|激活版|破解版|使用技巧|本地部署/

export function hasEffectiveSearchSignal(q: string): boolean {
  if (!q) return false
  if (NON_FILM_QUERY_HINT.test(q)) return false
  // 资源站防爬常把片名逐字空格切开（「悬 案 解 码」→ Dept. Q、「黑 镜」→ 黑镜）。
  // 合并「连续 ≥2 个单字汉字 token」，再对合并串整体查泛词表（「韩 剧」→「韩剧」仍拒）。
  // 「全 英剧」是 1 单字 + 1 双字 token，不构成连续单字段，仍按泛词拒绝。
  const mergedTokens: string[] = []
  let singleRun = ''
  const flush = () => {
    if (!singleRun) return
    if ([...singleRun].length >= 2) mergedTokens.push(singleRun)
    else mergedTokens.push(singleRun)
    singleRun = ''
  }
  for (const token of q.split(/\s+/).filter(Boolean)) {
    if (/^[\u4e00-\u9fff]$/.test(token)) singleRun += token
    else { flush(); mergedTokens.push(token) }
  }
  flush()
  return mergedTokens.some(token => {
    if (!token || GENERIC_QUERY_TOKENS.has(token)) return false
    const hanCount = [...token].filter(ch => /[\u4e00-\u9fff]/.test(ch)).length
    return hanCount >= 2 || token.length >= 4
  })
}

/**
 * 首选命中相似度守卫（导出便于单测；2026-09-29 实测「黄海」错配教训）：
 * TMDB 搜索按 popularity 混排，短中文标题会被字沾边的热门条目顶掉——「黄海」(2010 电影)
 * 的搜索首位被《黄金神威：北海道刺青囚人争奪編》(tv 2024) 压过，popularity 对决永远输 → 错绑。
 * 对齐 enrich.ts game 路由 0920 同款口径（dice>=0.3 或包含关系），双比对 zh 标题与原始标题
 * （跨语言查询靠原名命中，如 Breaking Bad↔绝命毒师）；不过线返回 null，调用方按未找到处理。
 * 2026-12-08 起先在入口加有效性闸门：清洗后空串/纯泛词变体直接拒，不透传到相似度判断。
 */
export function guardFirstHitByTitle(
  query: string,
  item: TmdbSearchItem | null
): TmdbSearchItem | null {
  if (!item) return null
  const q = cleanName(query)
  // 2026-12-08 有效性闸门：清洗后空串/纯泛词/季集残渣变体无有效作品名，放行只会被 popularity
  // 顶成错配（「圣诞特辑」→史努比、「韩剧」→生活不是韩剧）。原 `if (!q) return item` 是漏洞。
  if (!hasEffectiveSearchSignal(q)) {
    detailOnlyLogger.info(`[TmdbMetaService] 有效性闸门拒绝首条候选 "${query}"（清洗后="${q}" 无有效作品名）`)
    return null
  }
  const zh = cleanName(String(item.title || item.name || ''))
  const orig = cleanName(String(item.original_title || item.original_name || ''))
  const includes = (a: string, b: string) => Boolean(a && b && (a.includes(b) || b.includes(a)))
  if (includes(q, zh) || includes(q, orig)) return item
  const bestDice = Math.max(zh ? dice(q, zh) : 0, orig ? dice(q, orig) : 0)
  if (bestDice >= 0.3) return item
  detailOnlyLogger.info(
    `[TmdbMetaService] 相似度守卫拒绝首条候选 "${query}" → zh="${zh}" orig="${orig}" dice=${bestDice.toFixed(2)}`
  )
  return null
}

/**
 * movie/tv 双首位选优（导出便于单测；2026-12-07「废世界」错配教训）。
 * 两侧都过 guard 时旧逻辑按 popularity 选，但 tv 的《废柴的世界》1999 靠包含关系
 * 过硬、popularity 又压过 movie 的《废世界》2025 → 错绑。新增规则：标题 cleanName
 * 后与查询词**完全相等**的一侧为「精确命中」，精确侧优先于模糊侧（包含/dice），
 * 两侧都精确或都不精确时才回退 popularity。误伤极低——精确同名本就是最强信号。
 */
export function pickBestSearchHit(
  query: string,
  movieTop: TmdbSearchItem | null,
  tvTop: TmdbSearchItem | null
): { item: TmdbSearchItem; type: 'movie' | 'tv' } | null {
  if (!movieTop && !tvTop) return null
  const q = cleanName(query)
  const exact = (it: TmdbSearchItem | null) => {
    if (!it || !q) return false
    const zh = cleanName(String(it.title || it.name || ''))
    const orig = cleanName(String(it.original_title || it.original_name || ''))
    return zh === q || orig === q
  }
  const mExact = exact(movieTop)
  const tExact = exact(tvTop)
  if (mExact !== tExact) {
    const picked = mExact ? movieTop! : tvTop!
    return { item: picked, type: mExact ? 'movie' : 'tv' }
  }
  // 两侧都精确或都不精确：回退 popularity（旧行为）
  if (movieTop && tvTop) {
    return (tvTop.popularity ?? 0) > (movieTop.popularity ?? 0)
      ? { item: tvTop, type: 'tv' }
      : { item: movieTop, type: 'movie' }
  }
  if (movieTop) return { item: movieTop, type: 'movie' }
  if (tvTop) return { item: tvTop, type: 'tv' }
  return null
}

export default class TmdbMetaService extends SequentialItemJob<TmdbEnrichJobState> {
  protected readonly logTag = '[TmdbMetaService]'
  protected readonly eventKey = createShareTmdbEnrichEventKey
  protected readonly intervalMs = 600

  protected initState(total: number): Omit<TmdbEnrichJobState, 'jobId' | 'status'> {
    return { total, done: 0, enriched: 0, notFound: 0, failed: 0 }
  }

  protected finishedPayload(state: TmdbEnrichJobState): Record<string, unknown> {
    return { total: state.total, enriched: state.enriched, notFound: state.notFound, failed: state.failed }
  }

  /** 消息盒子弹要（0925）：全部成功=success，有未匹配/失败=warning，异常中断=error */
  protected finishedMessage(state: TmdbEnrichJobState) {
    const summary = `共 ${state.total} 条：成功 ${state.enriched} / 未匹配 ${state.notFound} / 失败 ${state.failed}`
    if (state.errorMessage) {
      return { level: 'error' as const, title: 'TMDB 匹配任务异常中断', content: `${summary}；中断原因：${state.errorMessage}` }
    }
    const level = state.failed > 0 || state.notFound > 0 ? ('warning' as const) : ('success' as const)
    return { level, title: `TMDB 匹配完成（${state.total} 条）`, content: summary }
  }

  /** 本任务冲突语义与链检/文件树/提码不同：复用会改别人的数据，直接 409 */
  protected onConflictRunning(): JobStart {
    throw new BusinessError('已有批量任务进行中，请稍后再试', 409)
  }

  /** 标题级单飞：同标题并发请求只打一次 API */
  private inflight = new Map<string, Promise<TmdbMetaColumn>>()
  /** 轻量 LRU 结果缓存（进程内，重启即失） */
  private cache = new Map<string, TmdbMetaColumn>()
  /** 瞬时失败负缓存（cleanTitle → 失败时间戳）：故障期防重复打满额超时请求 */
  private failCache = new Map<string, number>()
  /** 批量富化互斥：防止 admin 超时重试产生并发重叠批次 */

  /** cron_config 仓库（tmdb_config 键） */
  private configRepo = new CronConfigRepository()
  /** share 表访问走 repository（原直连 seq.models，2026-09-04 下沉） */
  private shareRepo = new ShareRepository()
  /** 配置内存缓存（tmdbGet 高频读；写接口清空） */
  private configCache: { value: TmdbConfig; at: number } | null = null

  /** 读取 TMDB 配置（cron_config 单一数据源，5min 内存缓存；未配置抛 400 指引接口） */
  async getConfig(): Promise<TmdbConfig> {
    if (this.configCache && Date.now() - this.configCache.at < CONFIG_CACHE_MS) return this.configCache.value
    const cfg = await this.peekConfig()
    if (!cfg.accessToken) {
      throw new BusinessError('TMDB accessToken 未配置，请 PUT /admin/share/tmdb-config 写入', 400)
    }
    this.configCache = { value: cfg, at: Date.now() }
    return cfg
  }

  /** 窥视当前配置（不抛错，未配置返回空结构；GET 接口用） */
  async peekConfig(): Promise<TmdbConfig> {
    const cfg = await this.configRepo.getJson<Partial<TmdbConfig>>(CONFIG_KEY, {})
    return { accessToken: '', ...cfg }
  }

  /** 写入 TMDB 配置（整体覆盖）并清内存缓存 */
  async setConfig(cfg: TmdbConfig): Promise<TmdbConfig> {
    await this.configRepo.setJson(CONFIG_KEY, cfg, 'TMDB 影视元数据配置（accessToken 主凭据 / apiKey 备用 / fixedIp DNS 污染 workaround）')
    this.configCache = null
    return cfg
  }

  /** 连通性测试：用当前配置请求 TMDB /3/configuration */
  async testConfig(): Promise<{ success: boolean; message: string; durationMs: number }> {
    const start = Date.now()
    try {
      await this.tmdbGet('/3/configuration')
      return { success: true, message: 'TMDB 连通正常', durationMs: Date.now() - start }
    } catch (e) {
      return { success: false, message: `TMDB 连通失败: ${(e as Error).message}`, durationMs: Date.now() - start }
    }
  }

  /**
   * TMDB GET（配置的 fixedIp 直连，失败回退常规 DNS 一次；fixedIp 未配则直接走域名）
   *
   * 2026-09-04 工程化收敛：从 private 转 public——titleMatcher 原复制了一份
   * 逐行相同的实现（含 token 缓存），现统一走本方法（凭据/缓存/回退单一来源）
   */
  async tmdbGet(apiPath: string, params: Record<string, string> = {}): Promise<any> {
    // 出口域名覆盖（仅回填/受限网络的脚本用）：线上默认走 api.themoviedb.org + fixedIp；
    // 某些云主机到 CloudFront 固定 IP 不通（503 upstream connect error），可用 api.tmdb.org 镜像域名。
    // 未设置本环境变量时行为与历史完全一致（生产进程不设置）。
    const overrideHost = process.env.TMDB_HOST_OVERRIDE || ''
    const host = overrideHost || HOST
    const url = new URL(apiPath, `https://${host}`)
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)

    const cfg = await this.getConfig()
    const first = overrideHost || cfg.fixedIp || HOST

    const doRequest = (host: string) =>
      new Promise<any>((resolve, reject) => {
        const req = https.get(
          {
            host,
            path: url.pathname + url.search,
            servername: host,
            headers: { host, accept: 'application/json', authorization: `Bearer ${cfg.accessToken}` },
            timeout: REQUEST_TIMEOUT_MS
          },
          res => {
            let body = ''
            res.on('data', c => (body += c))
            res.on('end', () => {
              if (res.statusCode && res.statusCode >= 400)
                return reject(new Error(`TMDB ${res.statusCode}: ${body.slice(0, 200)}`))
              try {
                resolve(JSON.parse(body))
              } catch {
                reject(new Error(`非 JSON 响应: ${body.slice(0, 200)}`))
              }
            })
          }
        )
        req.on('timeout', () => req.destroy(new Error(`请求超时(${REQUEST_TIMEOUT_MS}ms)`)))
        req.on('error', reject)
      })

    try {
      // 步骤 4 弹性加固：固定 IP 直连瞬时失败（网络抖动/超时/5xx）指数退避重试 2 次；
      // 4xx（鉴权/参数错）重试无意义，onFailedAttempt 抛错中止。主备 host 兜底逻辑保持不变
      return await pRetry(() => doRequest(first), {
        retries: 2,
        factor: 2,
        minTimeout: 1000,
        onFailedAttempt: (err) => {
          if (isTmdb4xxError(err)) throw err
        }
      })
    } catch (firstError) {
      if (first === host) throw firstError
      detailOnlyLogger.warn(`[TmdbMetaService] 固定 IP ${first} 失败，回退 DNS: ${(firstError as Error).message}`)
      return doRequest(host)
    }
  }

  /**
   * 按标题富化（并发查 movie/tv，popularity 高者胜，再取详情）。
   *
   * force=true 强制回源（2026-12-07 缓存污染治理）：跳过进程内 LRU + 持久缓存、
   * 失效旧缓存键、用实时首位结果覆盖写回。用于「重刮/手动重富化」这类明确要求
   * 重来的场景——否则缓存里一条历史错配（如 q:废世界→废柴的世界1999）会被
   * 后续所有同词富化无限复用，且手动重富化也绕不开。默认 false 保持旧行为。
   */
  async enrichByTitle(rawTitle: string, force = false): Promise<TmdbMetaColumn> {
    const title = normalizeMatchQuery(rawTitle).query || cleanTitle(rawTitle)
    const notFound: TmdbMetaColumn = {
      tmdbId: 0,
      source: 'tmdb',
      mediaType: 'movie',
      title: rawTitle,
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
    if (!title) return notFound

    const cacheKey = metaCacheKeys.query(title)
    if (force) {
      // 绕过两级缓存并失效旧键：清进程内 LRU + 在途单飞，删持久缓存错配行。
      // 之后必然回源，实时结果由下方 put 覆盖写回（正数刷新）。
      this.cache.delete(title)
      this.inflight.delete(title)
      await metaCacheService.invalidate('tmdb', cacheKey)
    } else {
      const cached = this.cache.get(title)
      if (cached) return cached

      const existing = this.inflight.get(title)
      if (existing) return existing

      // 0922 T5.2：二级持久缓存（进程内 LRU 未命中时查库，重启不丢；只缓存正向结果）
      const dbHit = await metaCacheService.get('tmdb', cacheKey)
      if (dbHit && Number((dbHit as any).tmdbId) > 0) {
        this.cache.set(title, dbHit as any)
        return dbHit as any
      }
    }

    const task = (async () => {
      try {
        const [movie, tv] = await Promise.all([
          this.tmdbGet('/3/search/movie', { query: title, language: 'zh-CN', page: '1' }),
          this.tmdbGet('/3/search/tv', { query: title, language: 'zh-CN', page: '1' })
        ])

        // 首选命中相似度守卫：拒绝 popularity 顶上来的不相似候选（详见 guardFirstHitByTitle 注释）
        const movieTop: TmdbSearchItem | null = guardFirstHitByTitle(title, movie.results?.[0] ?? null)
        const tvTop: TmdbSearchItem | null = guardFirstHitByTitle(title, tv.results?.[0] ?? null)
        // 选优：标题精确同名优先于 popularity（2026-12-07 废世界错配教训，见 pickBestSearchHit）
        const best = pickBestSearchHit(title, movieTop, tvTop)
        if (!best) return notFound

        const detail: TmdbDetail = await this.tmdbGet(`/3/${best.type}/${best.item.id}`, tmdbDetailAppendParams(best.type))
        const meta = tmdbDetailToMeta(detail, best.type, rawTitle)
        this.cache.set(title, meta)
        // 0922 T5.2：正向结果落持久缓存（fire-and-forget，不阻塞响应）
        void metaCacheService.put('tmdb', metaCacheKeys.query(title), 'multi', meta as any)
        if (this.cache.size > 2000) {
          // 简单防膨胀：超限清掉最早一半
          const drop = [...this.cache.keys()].slice(0, 1000)
          for (const k of drop) this.cache.delete(k)
        }
        return meta
      } finally {
        this.inflight.delete(title)
      }
    })()

    this.inflight.set(title, task)
    return task
  }

  /** 判断是否需要（重新）富化：无 meta，或 notFound 已过重试期 */
  private needsEnrich(meta: TmdbMetaColumn | null | undefined): boolean {
    if (!meta) return true
    if (!meta.notFound) return false
    return Date.now() - new Date(meta.retrievedAt).getTime() > NOT_FOUND_RETRY_MS
  }

  /**
   * 惰性富化单条 share（fire-and-forget 场景用）：需要时查 TMDB 并写库。
   * 返回是否实际触发（便于调用方记日志）。
   */
  async enrichShareLazy(share: {
    id: string
    title: string
    fileTree?: { tree?: { name?: string } | null } | null
    tmdbMeta?: TmdbMetaColumn | null
    manualMatch?: boolean
  }): Promise<boolean> {
    // 手动匹配的记录跳过自动富化
    if (share.manualMatch) return false
    if (!this.needsEnrich(share.tmdbMeta)) return false
    // 标题优先 share.title，回退文件树根名
    const title = share.title || share.fileTree?.tree?.name || ''
    if (!title) return false
    // 瞬时失败负缓存：TMDB/DB 故障期内同标题直接跳过，不打 API
    const failedAt = this.failCache.get(cleanTitle(title))
    if (failedAt && Date.now() - failedAt < FAIL_RETRY_MS) return false
    try {
      const meta = await this.enrichByTitle(title)
      // where 带标题快照：在途期间记录被改标题（含 enrichShareNow 重富化）则放弃写入，
      // 防旧标题 meta 晚到覆盖新结果
      const affected = await this.shareRepo.updateWhere(
        { tmdbMeta: meta, metaMatchStatus: metaMatchStatusOf(meta) },
        { id: share.id, title: share.title }
      )
      if (!affected) {
        detailOnlyLogger.warn(`[TmdbMetaService] 富化 ${share.id.slice(0, 8)} 放弃写库（标题已变更）`)
        return true
      }
      this.failCache.delete(cleanTitle(title))
      detailOnlyLogger.info(`[TmdbMetaService] 富化 ${share.id.slice(0, 8)} "${title}" → ${meta.notFound ? '未找到' : `${meta.title}(${meta.year})`}`)
      // item 化（0923 步骤6 收尾）：tmdbMeta 写入后 upsert share_item 主绑定镜像行（uk 幂等），
      // 旧 film/map 边停写——detach/attach 旧链路退役，与 manualBind 切换先例对称
      await shareItemService.syncShareItems(share.id, meta, [])
      return true
    } catch (e) {
      this.failCache.set(cleanTitle(title), Date.now())
      if (this.failCache.size > 500) {
        const drop = [...this.failCache.keys()].slice(0, 250)
        for (const k of drop) this.failCache.delete(k)
      }
      detailOnlyLogger.error(`[TmdbMetaService] 富化失败 ${share.id.slice(0, 8)} "${title}": ${(e as Error).message}`)
      return false
    }
  }

  /**
   * 后台单条立即富化（同步 await，强制重查绕过 needsEnrich）。
   * 记录不存在抛 BusinessError 404；返回富化后的 meta（含 notFound 标记形态）。
   */
  async enrichShareNow(id: string): Promise<TmdbMetaColumn> {
    const share = (await this.shareRepo.findById(id)) as
      | { id: string; title: string; fileTree?: { tree?: { name?: string } | null } | null; manualMatch?: boolean }
      | null
    if (!share) throw new BusinessError('分享不存在', 404)

    // 手动匹配的记录拒绝自动富化
    if (share.manualMatch) {
      throw new BusinessError('该资源已手动匹配影视信息，请先解除绑定后再操作', 400)
    }

    // 标题优先 share.title，回退文件树根名；空标题走 enrichByTitle 短路 notFound
    const title = share.title || share.fileTree?.tree?.name || ''
    // 强制重查：force 绕过进程内 LRU + 持久缓存并失效旧键（否则手动重富化永远拿缓存里的旧/错配 meta）
    const meta = await this.enrichByTitle(title, true)
    await this.shareRepo.update(share.id, { tmdbMeta: meta, metaMatchStatus: metaMatchStatusOf(meta) })
    detailOnlyLogger.info(`[TmdbMetaService] 立即富化 ${share.id.slice(0, 8)} "${title}" → ${meta.notFound ? '未找到' : `${meta.title}(${meta.year})`}`)
    // item 化（0923 步骤6 收尾）：立即富化后 upsert share_item 主绑定镜像行（同 enrichShareLazy）
    await shareItemService.syncShareItems(share.id, meta, [])
    return meta
  }

  /** 后台批量富化：扫 tmdbMeta 为空（含 notFound 过期）的记录，逐条处理；互斥 + 连续失败早停 */
  async batchEnrich(limit = 20): Promise<{ total: number; enriched: number; notFound: number; failed: number; earlyStopped: boolean }> {
    // 与按 IDs 富化任务共享基类锁（探测网盘 + TMDB 查询都打外部资源，避免并发挤占）
    if (this.isRunning()) throw new BusinessError('批量富化进行中，请稍后再试', 409)
    const lockState = this.startLocked(0)
    try {
      const rows = (await this.shareRepo.findNeedEnrichMeta(limit)) as Array<{
        id: string
        title: string
        fileTree: any
        tmdbMeta: TmdbMetaColumn | null
      }>

      const report = { total: rows.length, enriched: 0, notFound: 0, failed: 0, earlyStopped: false }
      let consecutiveFailures = 0
      for (const row of rows) {
        const ok = await this.enrichShareLazy(row)
        // enrichShareLazy 返回 false = 异常/空标题/负缓存命中（where 已保证 needsEnrich 恒 true）
        if (!ok) {
          report.failed++
          // 连续失败早停：TMDB 宕机时快速返回（负缓存命中虽也计 failed，但不打 API 秒回，不触发长等待）
          if (++consecutiveFailures >= BATCH_EARLY_STOP) {
            report.earlyStopped = true
            detailOnlyLogger.warn(`[TmdbMetaService] 批量富化连续 ${consecutiveFailures} 条失败，提前终止（已处理 ${report.enriched + report.notFound + report.failed}/${report.total}）`)
            break
          }
          continue
        }
        consecutiveFailures = 0
        // enrichShareLazy 后重读结果归类
        const fresh = (await this.shareRepo.findById(row.id)) as { tmdbMeta: TmdbMetaColumn | null } | null
        if (fresh?.tmdbMeta?.notFound) report.notFound++
        else if (fresh?.tmdbMeta) report.enriched++
        else report.failed++
      }
      // 0922 T5.4：批量富化结尾输出缓存命中汇总
      metaCacheService.summarize('batchEnrich')
      return report
    } finally {
      lockState.status = 'finished'
    }
  }

  // ========== 解除绑定（来源无关的通用清除操作） ==========

  /** 解除绑定（管理端清除手动匹配，恢复自动匹配能力） */
  async unbindTmdb(shareId: string): Promise<void> {
    const affected = await this.shareRepo.update(shareId, {
      tmdbMeta: null,
      manualMatch: false,
      metaMatchStatus: 'unmatched'
    })
    if (!affected) throw new BusinessError('分享不存在', 404)

    // P5-8.1：清 tmdbMeta 后删旧主绑定 film/map 边（fire-and-forget，detachSharePrimaryEdge 自吞异常）
    await filmService.detachSharePrimaryEdge(shareId)
    // item 化残留清理：删该资源的主绑定镜像边（evidence=null 边）+ 无边可挂的孤儿条目（自吞异常不阻断）
    await shareItemService.cleanupPrimaryMirrorEdges(shareId)
    detailOnlyLogger.info(`[TmdbMetaService] 解除绑定 ${shareId.slice(0, 8)}`)
  }

  // ========== 按 IDs 批量富化（异步任务 + WS 进度，2026-09-05 管理端多选操作） ==========

  /** startJob 同步返回给前端的任务凭据（进度走 WS），结构与链接检测对齐 */
  async startEnrichJobByIds(
    ids: string[],
    userId?: string
  ): Promise<{ jobId: string; total: number; reused: boolean }> {
    // 与链接检测任务共享互斥语义（探测网盘 + TMDB 查询都会打外部资源，避免并发挤占）
    if (this.isRunning()) return this.onConflictRunning()
    const uniqIds = [...new Set(ids.filter(Boolean))]
    if (!uniqIds.length) return { jobId: '', total: 0, reused: false }

    const rows = (await this.shareRepo.findWhereIn(uniqIds)) as Array<{
      id: string
      title: string
      url: string
      extractCode: string | null
      fileTree: any
      tmdbMeta: TmdbMetaColumn | null
    }>
    if (!rows.length) return { jobId: '', total: 0, reused: false }

    const job = this.startLocked(
      rows.length,
      userId ? { userId, type: 'tmdb-enrich', label: 'TMDB 匹配' } : undefined
    )
    // 审查报告 B1 分叉修复：异常兜底 publish finished（部分汇总），此前只 log 不 publish 会挂死前端进度
    this.guard(job, () => this.runEnrichJob(job, rows))
    return { jobId: job.jobId, total: job.total, reused: false }
  }

  /** 逐条：探测真实标题 → matchTitle 采信则覆盖 title+tmdbMeta；WS 推进度 */
  private async runEnrichJob(
    job: TmdbEnrichJobState,
    rows: Array<{
      id: string
      title: string
      url: string
      extractCode: string | null
      fileTree: any
      tmdbMeta: TmdbMetaColumn | null
      manualMatch?: boolean
    }>
  ) {
    const jobId = job.jobId
    detailOnlyLogger.info(`[TmdbMetaService] 按IDs富化任务启动 jobId=${jobId} 共 ${rows.length} 条`)

    for (const row of rows) {
      // 手动匹配的记录跳过
      if (row.manualMatch) {
        job.done++
        await this.publishProgress(job, {
          jobId,
          current: job.done,
          total: rows.length,
          id: row.id,
          title: row.title,
          outcome: 'skipped',
          summary: { enriched: job.enriched, notFound: job.notFound, failed: job.failed }
        })
        if (job.done < rows.length) await new Promise(r => setTimeout(r, 100))
        continue
      }

      let outcome: 'matched' | 'kept' | 'notFound' | 'failed' | 'skipped' = 'failed'
      let finalTitle: string | null = null
      try {
        // 步骤级进度（0925 用户需求：刮削实时提示当前进行到哪一步）——①内容探测
        await this.publishEnrichStep(job, rows.length, row, 'probe', '探测网盘真实标题')
        // ① 内容探测（复用链接检测同款 prober，取真实标题 + 树）
        const probed = await probeShare(row.url, { extractCode: row.extractCode, fetchTree: true })
        const probedTitle = probed && probed.linkStatus === LINK_STATUS.VALID ? probed.title : null
        // ② 标题匹配（树 × TMDB 别名池），fallback 保留现标题/搜索词
        const matched = await matchTitle({
          tree: probed?.tree ?? row.fileTree?.tree ?? null,
          realTitle: probedTitle,
          fallbackTitle: row.title || ''
        })
        if (matched?.matched && matched.meta && matched.finalTitle) {
          // 步骤级进度：②有置信匹配 → 写入
          await this.publishEnrichStep(job, rows.length, row, 'save', '写入匹配结果')
          await this.shareRepo.update(row.id, { title: matched.finalTitle, tmdbMeta: matched.meta, metaMatchStatus: metaMatchStatusOf(matched.meta) })
          finalTitle = matched.finalTitle
          outcome = finalTitle === row.title ? 'kept' : 'matched'
          job.enriched++
          // item 化（0923 步骤6 收尾）：matched 路径 upsert share_item（标题改写，主绑定同步）
          await shareItemService.syncShareItems(row.id, matched.meta, [])
        } else {
          // 无置信匹配：保留现标题，仅刷新 TMDB 富化（按现标题）
          // 步骤级进度：②无置信匹配 → 按标题搜索
          await this.publishEnrichStep(job, rows.length, row, 'search', '按标题搜索 TMDB')
          const meta = await this.enrichByTitle(row.title || '')
          await this.shareRepo.update(row.id, { tmdbMeta: meta, metaMatchStatus: metaMatchStatusOf(meta) })
          outcome = meta.notFound ? 'notFound' : 'kept'
          if (meta.notFound) job.notFound++
          else job.enriched++
          // item 化（0923 步骤6 收尾）：fallback 路径 upsert share_item（标题不变，主绑定 meta 同步）
          await shareItemService.syncShareItems(row.id, meta, [])
        }
      } catch (e: any) {
        detailOnlyLogger.warn(`[TmdbMetaService] 按IDs富化单条失败 id=${row.id.slice(0, 8)}: ${e?.message?.slice(0, 80)}`)
        job.failed++
      }

      job.done++
      await this.publishProgress(job, {
        jobId,
        current: job.done,
        total: rows.length,
        id: row.id,
        title: row.title,
        outcome,
        finalTitle,
        summary: { enriched: job.enriched, notFound: job.notFound, failed: job.failed }
      })
      if (job.done < rows.length) await new Promise(r => setTimeout(r, 600))
    }

    detailOnlyLogger.info(`[TmdbMetaService] 按IDs富化任务完成 jobId=${jobId} 成功=${job.enriched} 未匹配=${job.notFound} 失败=${job.failed}`)
    await this.publishFinished(job)
  }

  /**
   * 步骤级进度（0925 用户需求）：单条处理内部的阶段事件，复用 progress 通道；
   * current 取 done+1（正在处理第 N 条，与完成后 done++ 的值衔接不回跳），
   * 不带 outcome（结束才定论），前端据 step/stepLabel 显示「正在做什么」
   */
  private async publishEnrichStep(
    job: TmdbEnrichJobState,
    total: number,
    row: { id: string; title: string },
    step: 'probe' | 'search' | 'save',
    stepLabel: string
  ) {
    await this.publishProgress(job, {
      jobId: job.jobId,
      current: job.done + 1,
      total,
      id: row.id,
      title: row.title,
      step,
      stepLabel,
      summary: { enriched: job.enriched, notFound: job.notFound, failed: job.failed }
    })
  }
}

export const tmdbMetaService = new TmdbMetaService()
