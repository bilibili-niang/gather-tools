import { Op } from 'sequelize'
import { UniqueConstraintError } from 'sequelize'
import PanCrawlTaskRepository from '@/repository/PanCrawlTaskRepository'
import CronJobRepository from '@/repository/CronJobRepository'
import ShareRepository from '@/repository/ShareRepository'
import KeywordRepository from '@/repository/KeywordRepository'
import { BusinessError } from '@behind/utils'
import { detectPlatform, SHARE_STATUS } from '@/config/shareEnums'
import { shareTagService, DEFAULT_CRAWL_TAG_NAME } from '@/service/Share/ShareTagService'
import { buildKeywordCondition } from '@/service/Share/ShareService/query'
import { RateLimitError } from '@/utils/httpFetch'
import { realtimeEventBus } from '@/realtime/eventBus'
import { createPanCrawlEventKey } from '@/realtime/eventKey'
import { MovieKeywordCollector, type KeywordSource, type DoubanTag } from './search/movieKeywordCollector'
import { extractPanLinks, getUrlHash, extractExtractCodeFromUrl, normalizePanUrl } from './search/panLinkExtractor'
import { harvestPageCandidates } from './search/pageLinkHarvester'
import { matchTitle } from './search/titleMatcher'
import { tmdbMetaService } from '@/service/Share/TmdbMetaService'
import { metaEnrichService } from '@/service/Share/MetaEnrichService'
import { providerRegistry } from './search/providerRegistry'
import { providerConfigService } from './search/providerConfigService'
import type { PanCrawlSearchProvider } from './search/types'
import { probeShare, decideShareTitle } from '@/service/Share/LinkCheck/panShareProber'
import { verifyPanLink } from '@/service/Share/LinkCheck/panLinkChecker'
import { codeReviewRunner } from '@/service/Share/CodeReview/runner'
import { shareItemService } from '@/service/Share/ItemService'
import { LINK_STATUS } from '@/config/shareEnums'
import { error as logError, cron as cronLog, warn as logWarn, detailOnlyLogger } from '@/config/log4j'
import { PAN_CRAWL_MAX_PAGE_LIMIT, PAN_CRAWL_DEFAULT_PAGE_LIMIT, PAN_CRAWL_KEYWORD_LIMIT, PAN_CRAWL_COOLDOWN_DAYS } from './constants'

export interface CreatePanCrawlTaskInput {
  mode: 'auto' | 'manual'
  keywords?: string[]
  pageLimit?: number
  searchSuffix?: string
  remark?: string
  /** 自动模式：关键词来源（默认 ['douban']；'maoyan' 仅兼容历史配置，已下线） */
  keywordSources?: KeywordSource[]
  /** 自动模式：豆瓣标签轮换池（默认 ['热门']） */
  doubanTags?: DoubanTag[]
  // 2026-09-09 传参简化：keywordLimit/enableAutoKeyword/providerId/cooldownDays/autoImport 已摘除，
  // 分别写死 constants 的 PAN_CRAWL_KEYWORD_LIMIT=20 / PAN_CRAWL_COOLDOWN_DAYS=10、恒走默认 provider、始终入库
}

export interface ListPanCrawlTaskQuery {
  current?: number
  size?: number
  keyword?: string
  status?: string
  mode?: string
}

export interface KeywordProvider {
  /** sources/doubanTags 由调用方按任务配置传入（无状态设计：并发任务互不污染单例，2026-09-04） */
  collect(input: {
    keywordLimit: number
    pageLimit: number
    sources?: KeywordSource[]
    doubanTags?: DoubanTag[]
  }): Promise<string[]>
}

const TERMINAL_STATUSES = ['success', 'failed', 'canceled']

export default class PanCrawlService {
  private taskRepo = new PanCrawlTaskRepository()
  private shareRepo = new ShareRepository()
  private cronJobRepo = new CronJobRepository()
  private keywordRepo = new KeywordRepository()
  private keywordProvider: KeywordProvider
  private initialized = false

  constructor(options: { keywordProvider?: KeywordProvider } = {}) {
    // 默认使用 MovieKeywordCollector，从多个来源聚合热门电影
    this.keywordProvider = options.keywordProvider || new MovieKeywordCollector()
  }

  private async ensureInitialized(): Promise<void> {
    // 每次都重新加载配置，确保新增的配置能被使用
    await providerConfigService.initialize()
  }

  /** 恒走默认 provider（cron_config.pan_crawl_default_provider，管理端可切）；2026-09-09 起 providerId 不再由任务指定 */
  // public：R1 失效换源（ShareResupplyService）复用 provider 选择逻辑
  async getSearchProvider(): Promise<PanCrawlSearchProvider> {
    await this.ensureInitialized()
    const defaultProvider = providerRegistry.getDefault()
    if (!defaultProvider) {
      throw new BusinessError('没有可用的搜索提供者，请先配置搜索接口', 500)
    }
    return defaultProvider.provider
  }

  /**
   * 单关键词网盘链接搜索（R1 失效换源 / R2 剧集追更共用，与 runTask 主循环同策略）：
   * provider 搜索 1 页 + 页面探索线（失败静默降级）+ 链接提取截断。
   */
  async searchPanLinks(keyword: string, searchSuffix?: string, maxLinks = 8) {
    const provider = await this.getSearchProvider()
    const query = [keyword, searchSuffix].filter(Boolean).join(' ').trim()
    const result = await provider.search(query, 1, searchSuffix || undefined)
    let pageCandidates: Awaited<ReturnType<typeof harvestPageCandidates>> = []
    try {
      pageCandidates = await harvestPageCandidates(result.results)
    } catch (e: any) {
      detailOnlyLogger.trace(`[PanCrawlService.searchPanLinks] 页面探索线失败降级: ${(e as any)?.message?.slice(0, 100)}`)
    }
    return { query, links: extractPanLinks([...result.results, ...pageCandidates]).slice(0, maxLinks) }
  }

  async createTask(userId: string, data: CreatePanCrawlTaskInput) {
    if (!data.mode) throw new BusinessError('爬取模式必填', 400)
    const keywords = data.mode === 'manual'
      ? [...new Set((data.keywords || []).map(item => item.trim()).filter(Boolean))]
      : []
    if (data.mode === 'manual' && keywords.length === 0) {
      throw new BusinessError('手动模式下关键词不能为空', 400)
    }

    // 立即设置为 running，避免异步 runTask 更新前的竞态条件
    const task = await this.taskRepo.create({
      mode: data.mode,
      status: 'running',
      // 2026-09-09 传参简化：keywordLimit/cooldownDays 写死常量（任务行历史值不再生效），providerId 恒 null（走默认）
      keywordLimit: PAN_CRAWL_KEYWORD_LIMIT,
      pageLimit: data.pageLimit ?? null,
      searchSuffix: data.searchSuffix ?? null,
      keywords: keywords.length ? JSON.stringify(keywords) : null,
      totalKeywords: keywords.length,
      processedKeywords: 0,
      successCount: 0,
      failCount: 0,
      panLinkCount: 0,
      extractedCount: 0,
      importedCount: 0,
      duplicateCount: 0,
      remark: data.remark ?? null,
      errorMessage: null,
      providerId: null,
      // auto 模式来源 / 标签（manual 模式不写）
      // 修复 bug：cron job 旧 config 不传 sources/tags 时 JSON.stringify(null) → 字符串"null"，应保留 NULL
      // 兜底校验：过滤非法值，避免前端塞入无效数据
      keywordSources: data.mode === 'auto' && data.keywordSources
        ? JSON.stringify(data.keywordSources.filter((s: string) => ['douban', 'maoyan'].includes(s)))
        : null,
      doubanTags: data.mode === 'auto' && data.doubanTags
        ? JSON.stringify(data.doubanTags.filter((t: string) => ['热门', '高分', '电视剧', '综艺'].includes(t)))
        : null,
      cooldownDays: PAN_CRAWL_COOLDOWN_DAYS,
      // autoImport 列保留默认 true（爬取数据始终入库），接口层已摘除
      createdBy: userId,
      finishedAt: null
    } as any)
    detailOnlyLogger.trace(`[PanCrawlService.createTask] 任务创建成功: ${(task as any).id}, status=running`)

    await this.publishRealtime({
      key: createPanCrawlEventKey((task as any).id, 'status'),
      data: this.toProgress(task)
    })
    void this.runTask((task as any).id).catch((err: any) => {
      void this.updateTask((task as any).id, {
        status: 'failed',
        errorMessage: err?.message || '任务启动失败',
        finishedAt: new Date()
      }).catch(() => undefined)
    })
    return task
  }

  async runTask(taskId: string) {
    const task = await this.getTask(taskId)
    try {
      // 同步 cron_job 表的执行状态（manual/API 触发也记录最近执行时间）
      // 通过 CronJobRepository 走 ORM，避免在 service 写原生 SQL
      try {
        const cronJob = await this.cronJobRepo.findByType('panCrawl')
        if (cronJob) {
          await this.cronJobRepo.updateRunResult((cronJob as any).id, {
            status: 'running',
            lastRunAt: new Date(),
            lastRunStatus: '',
            lastRunMessage: ''
          })
        }
      } catch (e) {
        detailOnlyLogger.trace(`[PanCrawlService.runTask] cron_job 更新跳过: ${(e as any)?.message?.slice(0, 100)}`)
      }
      // 自动模式：解析来源/标签配置（写入任务时存的 JSON），作为参数传入 collect——
      // 不再写单例字段（原 setKeywordSourceOptions 并发任务会互相污染，2026-09-04 修复）
      let runSources: KeywordSource[] | undefined
      let runTags: DoubanTag[] | undefined
      if ((task as any).mode === 'auto') {
        try {
          // 默认只走豆瓣：maoyan 源已下线（接口不稳 + 热映语义不适合网盘站，2026-09-10）
          runSources = (task as any).keywordSources ? JSON.parse((task as any).keywordSources) as KeywordSource[] : ['douban']
          runTags = (task as any).doubanTags ? JSON.parse((task as any).doubanTags) as DoubanTag[] : ['热门']
        } catch {
          // 静默忽略：不传则 collector 用构造默认配置
        }
      }
      const searchProvider = await this.getSearchProvider()
      const input = await this.resolveKeywords(task, runSources, runTags)
      await this.updateTask(taskId, { keywords: JSON.stringify(input) })
      detailOnlyLogger.trace(`[PanCrawlService.runTask] 任务 ${taskId} 开始，关键词: ${JSON.stringify(input)}`)
      cronLog(`[PanCrawl] 任务 ${taskId} 开始，${input.length} 个关键词`)
      await this.updateTask(taskId, { status: 'running', totalKeywords: input.length, errorMessage: null })
      let successCount = Number((task as any).successCount || 0)
      let failCount = Number((task as any).failCount || 0)
      let totalLinksFound = Number((task as any).extractedCount ?? (task as any).panLinkCount ?? 0)
      let totalImported = Number((task as any).importedCount || 0)
      let totalDuplicate = Number((task as any).duplicateCount || 0)
      // 非空 = 因搜索接口限流(429)提前终止，结束时任务标 failed（已入库成果保留）
      let rateLimitAbortMessage = ''
      for (const [index, keyword] of input.entries()) {
        // 新增：查找或创建关键词记录，并更新使用时间
        let keywordRecord: any = null
        try {
          const { keyword: kw } = await this.keywordRepo.findOrCreate(keyword, 'auto', 'auto_task')
          keywordRecord = kw
          await this.keywordRepo.updateLastUsed(keywordRecord.id, taskId)
        } catch (e) {
          // 不影响主流程，但需入 app_log 可检索（2026-10-26 A2：trace 只落文件不落库，违背 §8.1 排查 SOP）
          logWarn(`[PanCrawlService.runTask] 更新关键词使用时间失败: ${(e as any)?.message}`)
        }
        // Zombie 兜底检测：若任务已被外部（cron.failZombieTask 等）标为 failed/canceled，
        // 提前终止避免 line 257 的 status='success' 反手覆盖回去。
        // 异常态（success/pending）也按防御原则一并 return。
        // DB 抖动静默继续——recoverStaleTasks（30min 启动兜底）会兜住真僵尸。
        try {
          // 状态探针走 repository（只取 status 字段，热循环尽量轻）
          const currentStatus = await this.taskRepo.findStatusById(taskId)
          if (currentStatus && currentStatus !== 'running') {
            detailOnlyLogger.trace(
              `[PanCrawlService.runTask] 任务 ${taskId} 已被外部标记 status=${currentStatus}，提前终止（处理 ${index}/${input.length} 关键词，累计提取 ${totalLinksFound} / 新增 ${totalImported} / 跳过 ${totalDuplicate}）`
            )
            cronLog(`[PanCrawl] 任务 ${taskId} 被外部终止 status=${currentStatus}（处理 ${index}/${input.length}）`)
            return
          }
        } catch (probeErr) {
          detailOnlyLogger.trace(`[PanCrawlService.runTask] 状态探针失败，继续本轮: ${(probeErr as any)?.message?.slice(0, 100)}`)
        }

        const query = [keyword, (task as any).searchSuffix].filter(Boolean).join(' ').trim()
        detailOnlyLogger.trace(`[PanCrawlService.runTask] 处理关键词 [${index + 1}/${input.length}]: ${query}`)
        cronLog(`[PanCrawl] [${index + 1}/${input.length}] ${keyword}`)
        try {
          const results = []
          const pageLimit = Math.min(PAN_CRAWL_MAX_PAGE_LIMIT, Math.max(1, Number((task as any).pageLimit || PAN_CRAWL_DEFAULT_PAGE_LIMIT)))
          for (let page = 1; page <= pageLimit; page += 1) {
            detailOnlyLogger.trace(`[PanCrawlService.runTask] 搜索第 ${page} 页...`)
            const result = await searchProvider.search(query, page, (task as any).searchSuffix || undefined)
            detailOnlyLogger.trace(`[PanCrawlService.runTask] 搜索返回 ${result.results.length} 条结果`)
            // 打印前 3 条结果的 URL 用于调试
            result.results.slice(0, 3).forEach((r, i) => {
              detailOnlyLogger.trace(`[PanCrawlService.runTask] 结果 ${i + 1}: ${r.url}`)
            })
            results.push(...result.results)
          }
          detailOnlyLogger.trace(`[PanCrawlService.runTask] 开始提取网盘链接...`)
          // 页面探索线：fetch 搜索结果页 + cheerio 解析正文容器，产出 page_html 线候选
          // 失败静默降级，仅用 snippet 线
          let pageCandidates: typeof results = []
          try {
            pageCandidates = await harvestPageCandidates(results)
          } catch (e: any) {
            detailOnlyLogger.trace(`[PanCrawlService.runTask] 页面探索线失败降级: ${(e as any)?.message?.slice(0, 100)}`)
          }
          const links = extractPanLinks([...results, ...pageCandidates])
          detailOnlyLogger.trace(`[PanCrawlService.runTask] 提取到 ${links.length} 条网盘链接`)
          cronLog(`[PanCrawl] 提取到 ${links.length} 条网盘链接`)
          links.forEach((link, i) => {
            detailOnlyLogger.trace(`[PanCrawlService.runTask] 链接 ${i + 1}: ${link.url} (${link.source})`)
          })
          const importedBefore = totalImported
          for (const link of links) {
            const { created } = await this.persistResource(taskId, keyword, query, link)
            if (created) totalImported += 1
            else totalDuplicate += 1
          }
          totalLinksFound += links.length  // 累加提取到的链接数
          successCount += 1

          // 新增：更新关键词统计字段（增量口径，updateStats 内部做累加）
          if (keywordRecord) {
            try {
              await this.keywordRepo.updateStats(keywordRecord.id, {
                searchCount: 1,
                successCount: 1,
                linkCount: links.length,
                importCount: totalImported - importedBefore
              })
            } catch (e) {
              // 静默忽略：不影响主流程
              detailOnlyLogger.trace(`[PanCrawlService.runTask] 更新关键词统计失败: ${(e as any)?.message}`)
            }
          }

          await this.updateTask(taskId, {
            processedKeywords: index + 1,
            successCount,
            failCount,
            panLinkCount: totalLinksFound,
            extractedCount: totalLinksFound,
            importedCount: totalImported,
            duplicateCount: totalDuplicate
          })
        } catch (error: any) {
          const errMsg = error?.message || '关键词处理失败'
          failCount += 1

          // 新增：更新关键词统计（搜索失败）
          if (keywordRecord) {
            try {
              await this.keywordRepo.updateStats(keywordRecord.id, {
                searchCount: 1,
                successCount: 0,
                linkCount: 0,
                importCount: 0
              })
              // 检查是否需要禁用无效关键词
              await this.keywordRepo.checkAndDisable(keywordRecord.id)
            } catch (e) {
              // 静默忽略：不影响主流程
              detailOnlyLogger.trace(`[PanCrawlService.runTask] 更新关键词统计失败: ${(e as any)?.message}`)
            }
          }

          // 类型化限流识别（RateLimitError instanceof）；保留 "429" 字符串兜底兼容未改造的 provider 文案
          if (error instanceof RateLimitError || errMsg.includes('429')) {
            // 限流已被确认：继续打请求只会白烧配额，立即终止剩余关键词（已入库成果保留）
            rateLimitAbortMessage = `搜索接口限流(429)，第 ${index + 1}/${input.length} 个关键词后提前终止`
            logError(`[PanCrawlService.runTask] ${rateLimitAbortMessage}`)
            await this.updateTask(taskId, {
              processedKeywords: index + 1,
              successCount,
              failCount,
              errorMessage: rateLimitAbortMessage
            })
            break
          }
          logError(`[PanCrawlService.runTask] 关键词 "${keyword}" 处理失败: ${errMsg}`)
          await this.updateTask(taskId, {
            processedKeywords: index + 1,
            successCount,
            failCount,
            errorMessage: errMsg
          })
        }
      }
      detailOnlyLogger.trace(`[PanCrawlService.runTask] 任务 ${taskId} 完成，成功: ${successCount}, 失败: ${failCount}, 提取=${totalLinksFound} 新增=${totalImported} 跳过=${totalDuplicate}`)
      cronLog(`[PanCrawl] 任务${rateLimitAbortMessage ? '提前终止' : '完成'}: 成功 ${successCount}, 失败 ${failCount}, 提取 ${totalLinksFound} 新增 ${totalImported} 跳过 ${totalDuplicate}`)
      if (rateLimitAbortMessage) {
        await this.updateTask(taskId, { status: 'failed', errorMessage: rateLimitAbortMessage, finishedAt: new Date() })
        await this.syncCronJobRunEnd(taskId, 'failed', rateLimitAbortMessage)
        return
      }
      await this.updateTask(taskId, { status: 'success', finishedAt: new Date() })
      // 同步 cron_job.status=idle + lastRunStatus=success（让 cron_job.lastRunAt 与 pan_crawl_task 一致）
      await this.syncCronJobRunEnd(taskId, 'success')
    } catch (error: any) {
      logError(`[PanCrawlService.runTask] 任务 ${taskId} 失败: ${error?.message}`)
      cronLog(`[PanCrawl] 任务失败: ${error?.message}`)
      await this.updateTask(taskId, { status: 'failed', errorMessage: error?.message || '任务执行失败', finishedAt: new Date() })
      await this.syncCronJobRunEnd(taskId, 'failed', error?.message)
      throw error
    }
  }

  /** 任务结束同步 cron_job 状态（成功/失败），由 runTask 调用 */
  private async syncCronJobRunEnd(taskId: string, result: 'success' | 'failed', message?: string) {
    try {
      const cronJob = await this.cronJobRepo.findByType('panCrawl')
      if (cronJob) {
        await this.cronJobRepo.updateRunResult((cronJob as any).id, {
          status: result === 'success' ? 'idle' : 'error',
          lastRunAt: new Date(),
          lastRunStatus: result,
          lastRunMessage: message?.slice(0, 200) ?? ''
        })
      }
    } catch (e) {
      detailOnlyLogger.trace(`[PanCrawlService.syncCronJobRunEnd] 同步失败: ${(e as any)?.message?.slice(0, 100)}`)
    }
  }

  /** 解析任务关键词：manual 直读 JSON；auto 走 collector（sources/tags 按任务配置传入）+ 冷却过滤 */
  private async resolveKeywords(task: any, runSources?: KeywordSource[], runTags?: DoubanTag[]) {
    if (task.mode === 'manual') {
      try { return JSON.parse(task.keywords || '[]') as string[] } catch { return [] }
    }
    if (!this.keywordProvider) throw new BusinessError('自动关键词 provider 未配置', 500)
    const keywords = await this.keywordProvider.collect({
      keywordLimit: PAN_CRAWL_KEYWORD_LIMIT,
      pageLimit: Number(task.pageLimit || PAN_CRAWL_DEFAULT_PAGE_LIMIT),
      sources: runSources,
      doubanTags: runTags
    })
    const clean = [...new Set(keywords.map(item => item.trim()).filter(Boolean))].slice(0, PAN_CRAWL_KEYWORD_LIMIT)

    // 冷却期过滤：查询最近 N 天已用过的关键词（使用新表 pan_crawl_keyword）
    // 2026-09-09 传参简化：N 写死 PAN_CRAWL_COOLDOWN_DAYS=10，不再读任务配置且不可关闭
    const cooldownDays = PAN_CRAWL_COOLDOWN_DAYS
    if (cooldownDays > 0) {
      const cooldownKeywords = await this.keywordRepo.findRecentUsed(cooldownDays)
      if (cooldownKeywords.size > 0) {
        const before = clean.length
        // 使用规范化后的关键词进行匹配
        const filtered = clean.filter(k => {
          const normalized = k.trim().replace(/\s+/g, '').toLowerCase()
          return !cooldownKeywords.has(normalized)
        })
        const dropped = before - filtered.length
        detailOnlyLogger.trace(`[PanCrawlService.resolveKeywords] 冷却期=${cooldownDays}d 命中 ${dropped} 个已用关键词（候选池 ${before} → 输出 ${filtered.length}）`)
        cronLog(`[PanCrawl] 冷却过滤：${dropped} 个词在 ${cooldownDays}d 内已使用`)
        if (filtered.length === 0 && before > 0) {
          // 池子耗尽：取原始候选前 3 兜底（避免空跑）
          const fallback = clean.slice(0, Math.min(3, clean.length))
          detailOnlyLogger.trace(`[PanCrawlService.resolveKeywords] 冷却耗尽，兜底 ${fallback.length} 词`)
          cronLog(`[PanCrawl] 关键词池耗尽，兜底使用 ${fallback.length} 个历史词`)
          return fallback
        }
        return filtered
      }
    }

    return clean
  }

  /**
   * 写入一条网盘分享资源，含三层去重防御：
   *  1. 应用层预检查（同 hash 未删则跳过）—— 减少 insert 异常开销
   *  2. 唯一索引兜底（捕获 UniqueConstraintError 视作重复）
   *  3. 标准化 URL 后再算 hash（剥 query / pwd → 落库 extractCode）
   *
   * 返回 { share, created }，created=false 表示本资源已存在（重复跳过）
   */
  // public：R1 失效换源（ShareResupplyService）复用完整入库管线（验活/建树/TMDB/去重/打标）
  async persistResource(taskId: string, keyword: string, query: string, link: { url: string; extractCode?: string | null; source: string; searchTitle: string }) {
    // ① 先取走 pwd/query 中的提取码，避免 normalizePanUrl 一并剥掉丢失
    const extractCode = extractExtractCodeFromUrl(link.url)
    const normalized = normalizePanUrl(link.url)
    if (!normalized) {
      detailOnlyLogger.trace(`[persistResource] URL 规范化失败，跳过: ${link.url}`)
      return { share: null, created: false }
    }
    const urlHash = getUrlHash(normalized)
    detailOnlyLogger.trace(`[persistResource] 检查链接: original=${link.url}, normalized=${normalized}, urlHash=${urlHash}, extractCode=${extractCode}`)

    // 应用层预检查（走 repository）
    const existing = await this.shareRepo.findOneWhere({ urlHash, deletedAt: null })
    if (existing) {
      detailOnlyLogger.trace(`[persistResource] 链接已存在（应用层去重），跳过: ${link.url} -> ${normalized}`)
      return { share: existing, created: false }
    }

    const platform = detectPlatform(normalized)
    let finalExtractCode = link.extractCode ?? extractCode

    // 验活拦截（2026-09-04 回迁 demo 链路）：入库前判死活，INVALID 直接丢弃防污染。
    // probeShare（夸克/阿里内容级探测）与 verifyPanLink（HTML 文案）复用同一链路；
    // ERROR（风控/网络）不误杀，保守放行入库
    let checkLinkStatus: number | null = null
    let checkReason = ''
    try {
      let check = await verifyPanLink(normalized, { extractCode: finalExtractCode, fetchTree: false })
      // 正文配对码可能张冠李戴（聚合页多资源串码）：码被百度拒绝时降级无码复测一次，
      // 复测仍失效才丢弃，防误杀本可无码使用的真分享；复测通过则弃码保存——
      // 错码一旦落库，后续链检会带码探测 -9 把活链误标失效
      if (check.linkStatus === LINK_STATUS.INVALID && finalExtractCode) {
        const retry = await verifyPanLink(normalized, { fetchTree: false })
        if (retry.linkStatus !== LINK_STATUS.INVALID) {
          detailOnlyLogger.trace(`[persistResource] 提取码被拒，无码复测通过弃码保存: ${normalized}`)
          finalExtractCode = null
          check = retry
        }
      }
      checkLinkStatus = check.linkStatus
      checkReason = check.reason
      if (check.linkStatus === LINK_STATUS.INVALID) {
        detailOnlyLogger.trace(`[persistResource] 验活失效，丢弃: ${normalized} -> ${check.reason}`)
        return { share: null, created: false }
      }
    } catch (e: any) {
      detailOnlyLogger.trace(`[persistResource] 验活异常放行: ${normalized} -> ${e?.message || e}`)
    }

    // 内容级探测（2026-09-03）：夸克支持标题+文件树；其余平台 probeShare 返回 null 走降级；
    // 网络异常/超时也降级——探测是增强项，绝不能阻塞或中断爬取主流程
    let probed: Awaited<ReturnType<typeof probeShare>> = null
    try {
      probed = await probeShare(normalized, { extractCode: finalExtractCode, fetchTree: true })
    } catch (e: any) {
      detailOnlyLogger.trace(`[persistResource] probe 异常降级原行为: ${normalized} -> ${e?.message || e}`)
    }
    // 建树未成功的浮出观测（probeShare 内部已按平台策略多重退避，走到这里=仍无树）
    if (probed && probed.linkStatus === LINK_STATUS.VALID && !probed.tree && probed.reason) {
      detailOnlyLogger.warn(`[persistResource] 建树未成功: ...${normalized.slice(-24)} reason=${probed.reason.slice(0, 100)}`)
    }

    // 标题匹配（2026-09-04 方案 B 回灌）：文件树真实文件名 × TMDB 官方条目（dice×别名池）
    // 优先于关键词富化；matched=false / 内部异常返回 null 时回退老链路，不阻塞入库
    let tmdbMeta: Awaited<ReturnType<typeof tmdbMetaService.enrichByTitle>> | null = null
    let ingestRoute: 'book' | 'tmdb' | null = null
    let finalTitle: string
    let titleSource: string
    const matched = await matchTitle({
      tree: probed?.tree ?? null,
      realTitle: probed?.title ?? null,
      fallbackTitle: link.searchTitle || keyword
    })
    if (matched?.matched && matched.meta && matched.finalTitle) {
      tmdbMeta = matched.meta
      finalTitle = matched.finalTitle
      titleSource = matched.basis
      detailOnlyLogger.trace(`[persistResource] titleMatcher 采信: ${matched.basis} sim=${matched.sim}`)
    } else {
      // 老链路兜底：关键词富化 + 决策 V2（真实标题(与TMDB官方一致) > 树名(一致) > 搜索关键词 > searchTitle）
      // 2026-12-02：电子书（书名号+格式后缀 / 文档主导树）改走 Google Books→豆瓣多源，
      // 不再把书名当电影查 TMDB 拿 notFound 占位；影视保持原 enrichByTitle 行为。
      try {
        const enriched = await metaEnrichService.enrichForIngest(keyword, probed?.tree ?? null)
        tmdbMeta = enriched.meta
        ingestRoute = enriched.route
      } catch (e: any) {
        detailOnlyLogger.trace(`[persistResource] 兜底富化失败降级: ${keyword} -> ${e?.message || e}`)
      }
      const treeRootNames = probed?.tree
        ? [probed.tree.name, ...(probed.tree.children || []).map(c => c.name)]
        : []
      const decision = decideShareTitle({
        searchQuery: query,
        realTitle: probed?.title ?? null,
        treeRootNames,
        currentTitle: link.searchTitle,
        tmdb: tmdbMeta
      })
      finalTitle = decision.title || keyword || link.searchTitle
      titleSource = decision.source
      detailOnlyLogger.trace(`[persistResource] titleMatcher 未采信（${matched?.basis || 'null'}），走决策 V2: ${titleSource} route=${ingestRoute ?? 'unknown'} source=${tmdbMeta?.source ?? '-'}`)
    }

    detailOnlyLogger.trace(`[persistResource] 写入 share 表: ${normalized}（title=${finalTitle.slice(0, 40)} 来源=${titleSource}${probed ? ` linkStatus=${probed.linkStatus}` : ' 未探测'}）`)
    const createPayload: Record<string, any> = {
      userId: 'system',
      // 决策后的标题：真实分享标题（含搜索词时）优先，证据不足兜底搜索词，最后 searchTitle
      title: finalTitle,
      url: normalized,
      urlHash,
      extractCode: finalExtractCode,
      platform,
      sourceType: 'crawl',
      taskId,
      searchQuery: query,
      source: link.source,
      status: SHARE_STATUS.ONLINE
    }
    if (tmdbMeta) createPayload.tmdbMeta = tmdbMeta
    if (checkLinkStatus !== null) {
      // 验活结果（verifyPanLink/probeShare 双源）；probeShare 结果优先级更高，见下方覆盖逻辑
      createPayload.linkStatus = checkLinkStatus
      createPayload.linkCheckedAt = new Date()
      createPayload.linkCheckReason = `[verify:${checkReason.slice(0, 80)}]`
    }
    if (probed) {
      createPayload.linkStatus = probed.linkStatus
      createPayload.linkCheckedAt = new Date()
      // reason 语义对齐 LinkCheckService（链接判定依据）；标题决策来源前缀便于排查
      createPayload.linkCheckReason = `[title:${titleSource}][verify:${checkReason.slice(0, 60)}] ${probed.reason}`.slice(0, 255)
      if (probed.tree) {
        createPayload.fileTree = {
          version: 1,
          tree: probed.tree,
          fileCount: probed.fileCount,
          totalSize: probed.totalSize,
          probedAt: new Date().toISOString(),
          truncated: probed.truncated
        }
      }
    }
    let share
    try {
      share = await this.shareRepo.create(createPayload as any)
    } catch (error) {
      if (!(error instanceof UniqueConstraintError)) throw error
      const concurrent = await this.shareRepo.findOneWhere({ urlHash, deletedAt: null })
      if (!concurrent) throw error
      detailOnlyLogger.trace(`[persistResource] 链接已存在（唯一索引并发去重），跳过: ${normalized}`)
      return { share: concurrent, created: false }
    }
    detailOnlyLogger.trace(`[persistResource] 写入成功: id=${(share as any).id}`)
    // 默认打「网盘资源」类型标签（幂等；失败不阻断爬取主流程，可由回填脚本补齐）。
    // 爬取来源的该标签视为默认类型，后续在 setShareTags 服务层强制保留
    try {
      const panTag = await shareTagService.ensureTagByName(DEFAULT_CRAWL_TAG_NAME)
      await shareTagService.mapShareToTag((share as any).id, panTag.id)
    } catch (tagError) {
      detailOnlyLogger.trace(`[persistResource] 默认标签挂载失败（不影响入库）: ${(tagError as Error)?.message}`)
    }

    // P5-8.3：入库即直挂 film/map（爬取主路径最快的入口）；
    // titleMatcher 不产 works，仅直挂主绑定边；CodeReviewRunner.run:81 后续会补 works 边
    // item 化双写（.docs/09-22 步骤4）：主绑定镜像为 share_item 行
    void shareItemService
      .syncShareItems((share as any).id, (share as any).tmdbMeta ?? null, [])
      .catch((e: any) => logError(`[PanCrawl] 入库写 share_item 失败 ${(share as any).id}: ${String(e?.message || e).slice(0, 160)}`))

    // 入库即审查（2026-09-15 代码审查化）：零成本规则引擎 fire-and-forget，
    // 串行队列防 TMDB 富化并发冲击；异常只记日志，绝不阻断爬取主流程
    codeReviewRunner.enqueue({
      id: (share as any).id,
      title: (share as any).title,
      platform: (share as any).platform,
      tmdbMeta: (share as any).tmdbMeta ?? null,
      fileTree: (share as any).fileTree ?? null,
      manualMatch: Boolean((share as any).manualMatch)
    })

    await this.publishRealtime({
      key: createPanCrawlEventKey(taskId, 'resource'),
      data: {
        taskId,
        resource: {
          id: (share as any).id,
          title: (share as any).title,
          platform: (share as any).platform,
          url: (share as any).url
        }
      }
    })
    return { share, created: true }
  }

  private async updateTask(taskId: string, data: Record<string, any>) {
    await this.taskRepo.update(taskId, data)
    const task = await this.getTask(taskId)
    const eventType = data.status ? 'status' : 'progress'
    await this.publishTaskEvent(task, eventType)
    if (TERMINAL_STATUSES.includes(task.status)) {
      await this.publishRealtime({ key: createPanCrawlEventKey(taskId, 'finished'), data: this.toProgress(task) })
    }
    return task
  }

  private async publishRealtime<T>(event: { key: string; data: T }) {
    try {
      await realtimeEventBus.publish(event)
    } catch {
      // 实时推送失败不能回滚已经成功写入的任务状态
    }
  }

  private toProgress(task: any) {
    return {
      taskId: task.id,
      status: task.status,
      totalKeywords: task.totalKeywords,
      processedKeywords: task.processedKeywords,
      successCount: task.successCount,
      failCount: task.failCount,
      panLinkCount: task.panLinkCount,
      extractedCount: task.extractedCount ?? task.panLinkCount ?? 0,
      importedCount: task.importedCount ?? 0,
      duplicateCount: task.duplicateCount ?? 0,
      updatedAt: task.updatedAt
    }
  }

  private async publishTaskEvent(task: any, event: 'status' | 'progress') {
    await this.publishRealtime({ key: createPanCrawlEventKey(task.id, event), data: this.toProgress(task) })
  }

  async getTask(taskId: string) {
    const task = await this.taskRepo.findById(taskId)
    if (!task) throw new BusinessError('任务不存在', 404)
    return task
  }

  async getTaskProgress(taskId: string) {
    return this.toProgress(await this.getTask(taskId))
  }

  /**
   * 爬取僵尸守卫（2026-10-22 自 PanCrawlJob 下沉，cron job 与工作流节点共用）：
   * 遍历**全部** running 任务——逐条判僵尸并标失败；只要还有任一活任务在跑就拦截（canRun=false）。
   * 2026-12-02 修复：旧实现只看第一条 running，首条活/第二条僵尸时会永久阻塞自动爬取。
   */
  async guardZombie(staleMsThreshold = 10 * 60 * 1000): Promise<{ canRun: boolean; runningId?: string }> {
    const pageSize = 200
    let current = 1
    let liveTask: any = null
    for (;;) {
      const page = await this.listTasks({ status: 'running', current, size: pageSize })
      if (!page.records.length) break
      for (const task of page.records as any[]) {
        const staleMs = Date.now() - new Date(task.updatedAt).getTime()
        if (staleMs > staleMsThreshold) {
          await this.failZombieTask(
            task.id,
            `僵尸任务兜底：超过 ${staleMsThreshold / 60000} 分钟无进度更新（最后更新 ${new Date(task.updatedAt).toISOString()}）`
          )
        } else if (!liveTask) {
          liveTask = task
        }
      }
      if (current * pageSize >= page.total) break
      current += 1
    }
    return liveTask ? { canRun: false, runningId: liveTask.id } : { canRun: true }
  }

  /** 将超时无进度的僵尸任务标记为失败（由 PanCrawlJob 调度兜底触发） */
  async failZombieTask(taskId: string, reason: string) {
    await this.updateTask(taskId, {
      status: 'failed',
      errorMessage: reason,
      finishedAt: new Date()
    })
    await this.syncCronJobRunEnd(taskId, 'failed', reason)
  }

  /**
   * 启动时清理僵尸任务：超过 30 分钟无进度更新的 pending/running 一律标记 canceled（已中断）。
   * 2026-10-08 语义收口：进程重启中断 ≠ 运行故障——canceled 不进告警连败判定、
   * 前端渲染灰色「已中断」，failed 只保留给真故障（执行报错/10 分钟停滞兜底）。
   *
   * 注意：不做"续跑"—— 爬取任务不幂等（重跑会重复搜索浪费配额），
   * 且任务只存在于单进程内存中，进程重启后 running 状态必然是僵尸；
   * 之前的实现是 touch updatedAt + 重新 runTask，会让僵尸每次启动"续命"，
   * 反复占用 running 状态导致后续调度全部被防重入跳过。
   * 想重新爬取由 cron 正常调度或手动建任务即可。
   */
  async recoverStaleTasks() {
    // 分钟阈值由 repo 内 DB 侧 NOW() 比较（JS Date 序列化有时区错位，实测偏 8h）
    const staleTasks = await this.taskRepo.findStaleTasks(30)
    for (const task of staleTasks) {
      // 乐观条件更新：where 含预期 status，防并发覆盖他人状态（下沉 repository）
      await this.taskRepo.failStaleAtomically(task.id, (task as any).status, {
        status: 'canceled',
        errorMessage: `僵尸任务清理：超过 30 分钟无进度更新（最后更新 ${new Date((task as any).updatedAt).toISOString()}），进程重启中断，自动标记取消`,
        finishedAt: new Date()
      })
      cronLog(`[PanCrawl] 启动清理僵尸任务 ${task.id} → canceled（status=${(task as any).status}, 最后更新 ${(task as any).updatedAt}）`)
    }
  }

  async listTasks(query: ListPanCrawlTaskQuery) {
    const where: any = {}
    if (query.status) where.status = query.status
    if (query.mode) where.mode = query.mode
    if (query.keyword?.trim()) where.remark = { [Op.like]: `%${query.keyword.trim()}%` }
    return this.taskRepo.paginate({ current: query.current || 1, size: query.size || 20 }, { where, order: [['createdAt', 'DESC']] })
  }

  /**
   * 查询爬取来源的分享资源列表（Share 表 sourceType='crawl'）
   *
   * 2026-12-03 搜索性能优化：
   * - keyword 长词走 ngram FULLTEXT（title/originalTitle 双列），单字符降级 LIKE（保持语义）
   * - 走 listParallel 三段式 + 瘦列投影：ResourceItem 只需 11 列，不再 SELECT * 拉 545MB 胖 JSON
   * - size clamp 200：防止超大页把大 JSON 行灌进 filesort（历史 Out of sort memory 风险）
   */
  async listResources(query: {
    current?: number
    size?: number
    taskId?: string
    platform?: string
    source?: string
    keyword?: string
  }) {
    const where: any = { sourceType: 'crawl', deletedAt: null }
    if (query.taskId) where.taskId = query.taskId
    if (query.platform) where.platform = query.platform
    if (query.source) where.source = query.source
    if (query.keyword?.trim()) {
      const cond = buildKeywordCondition(query.keyword)
      if (cond[Op.and]) where[Op.and] = [...((where[Op.and] as unknown[]) ?? []), cond[Op.and]]
      else if (cond[Op.or]) where[Op.or] = cond[Op.or]
    }
    const size = Math.min(Math.max(Number(query.size) || 20, 1), 200)
    return this.shareRepo.listParallel(
      { current: Math.max(Number(query.current) || 1, 1), size },
      {
        where,
        order: [['createdAt', 'DESC'], ['id', 'ASC']],
        // ResourceItem 契约字段（type.ts:97-109），排除 fileTree/tmdbMeta/aiReviewResult 胖 JSON
        attributes: ['id', 'taskId', 'title', 'url', 'platform', 'source', 'searchQuery', 'sourceType', 'status', 'createdAt', 'updatedAt']
      }
    )
  }
}

export const panCrawlService = new PanCrawlService()
