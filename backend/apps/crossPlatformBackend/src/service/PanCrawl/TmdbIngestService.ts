/**
 * TMDB 片单批量收录服务（ingest-tmdb-movies 脚本服务端化）
 *
 * 来源：.docs/09-14/TMDB片单批量收录定时任务需求.md
 * 前身：scripts/ingest-tmdb-movies.mts（2026-09-14 手工脚本，逻辑原样下沉，行为口径不变）
 *
 * 一轮（runRound）流程：
 *   1. TMDB discover 拉片单（tv/movie，按需上限 = min(targetTotal, 预算×批大小×1.5)，全球热度序）
 *   2. 冷却过滤（keywordRepo.findRecentUsed(10)，与管线同口径）
 *   3. share 库存过滤（tmdbMeta.tmdbId 命中或 title 归一化命中即跳过，限 source=tmdb/缺省 + mediaType 对齐）
 *   4. 按预算取前 N 部分批：每批一个真实 pan_crawl_task 任务行（后台爬取列表可见现场）
 *   5. 逐片：searchPanLinks（UAPI + 页面探索 + 提链）→ persistResource（验活/匹配/入库/去重）
 *   6. 连续 3 批零导入熔断；批次收口推进任务行统计
 *
 * 断点续跑：冷却 + 库存过滤天然去重，重启/中断后下一轮自动续。
 */
import { panCrawlService } from '@/service/PanCrawl/PanCrawlService'
import PanCrawlTaskRepository, { TMDB_TASK_REMARK_PREFIX } from '@/repository/PanCrawlTaskRepository'
import KeywordRepository, { normalizeTitle } from '@/repository/KeywordRepository'
import { tmdbMetaService } from '@/service/Share/TmdbMetaService'
import { detailOnlyLogger } from '@/config/log4j'

export interface TmdbIngestConfig {
  /** 片单类型：tv（默认）| movie */
  catalogType: 'tv' | 'movie'
  /** 按演员收录（选填）：传入时片单=该演员参演电影（discover with_cast），仅支持 movie；空=全球热度片单 */
  personName?: string
  /** 片单拉取上限（discover 总量天花板） */
  targetTotal: number
  /** 单轮批次预算 */
  batchBudget: number
  /** 每批片数 */
  batchSize: number
}

export interface TmdbIngestRoundResult {
  ok: boolean
  /** 熔断/片单为空等原因摘要（ok=false 时必给） */
  message: string
  catalogSize: number
  cooldownSkipped: number
  inventorySkipped: number
  pendingCount: number
  executedBatches: number
  imported: number
  duplicate: number
  failed: number
  /** 逐片失败样本（title | 错误摘要） */
  failedSamples: string[]
  elapsedMinutes: number
}

/** 步骤上报（job 层接 logCron 落 cron_log） */
export type IngestStepHook = (message: string, data?: Record<string, any>) => Promise<void>

const MOVIE_INTERVAL_MS = 2000
const EMPTY_BATCH_ABORT = 3
const MAX_LINKS_PER_TITLE = 8
const FAILED_SAMPLE_LIMIT = 5
/** 库存过滤分块大小（IN 列表上限） */
const INVENTORY_CHUNK = 400

/** 任务行 remark 前缀（重入判定与进度查询的唯一识别符，勿改）；单一数据源在 PanCrawlTaskRepository */
const TASK_REMARK_PREFIX = TMDB_TASK_REMARK_PREFIX

class TmdbIngestService {
  private taskRepo = new PanCrawlTaskRepository()
  private keywordRepo = new KeywordRepository()

  /** 是否有本类型收录轮在跑（只认本类型任务行前缀，不干扰普通 panCrawl 任务） */
  async hasRunningRound(): Promise<boolean> {
    const row = await this.findLatestTaskRow(true)
    return !!row
  }

  /**
   * 实时进度摘要（定时任务列表「当前进度」列数据源）
   * running 行优先（批次进行中：已处理 X/M · 入库 Y），否则返回最近一条终态行摘要，无历史返回 null
   */
  async getLiveProgress(): Promise<string | null> {
    const running = await this.findLatestTaskRow(true)
    if (running) {
      const batchNo = this.parseBatchNo(running.remark)
      return `第 ${batchNo} 批进行中：已爬 ${running.processedKeywords ?? 0}/${running.totalKeywords ?? '?'} · 入库 ${running.importedCount ?? 0}`
    }
    const latest = await this.findLatestTaskRow(false)
    if (!latest) return null
    const statusLabel = latest.status === 'success' ? '完成' : latest.status === 'failed' ? '失败' : latest.status
    return `最近批次${this.parseBatchNo(latest.remark)}（${statusLabel}）：入库 ${latest.importedCount ?? 0} / 重复 ${latest.duplicateCount ?? 0}`
  }

  /** 执行一轮（预算制），全程通过 onStep 上报进度 */
  async runRound(config: TmdbIngestConfig, onStep: IngestStepHook): Promise<TmdbIngestRoundResult> {
    const startedAt = Date.now()
    const catalogType = config.catalogType === 'movie' ? 'movie' : 'tv'
    const personName = String(config.personName || '').trim()
    if (personName && catalogType !== 'movie') {
      return this.roundResult({ ok: false, message: `按演员收录仅支持电影（catalogType=movie），收到 catalogType=${config.catalogType}`, startedAt })
    }
    const targetTotal = Math.min(5000, Math.max(20, Number(config.targetTotal) || 3000))
    const batchBudget = Math.min(20, Math.max(1, Number(config.batchBudget) || 4))
    const batchSize = Math.min(100, Math.max(10, Number(config.batchSize) || 50))
    // 按需拉取：本轮预算 × 1.5 覆盖过滤损耗，不盲目拉满 targetTotal（省 TMDB 配额）
    const fetchLimit = Math.min(targetTotal, Math.ceil(batchBudget * batchSize * 1.5))

    // ---- 1. 片单拉取 ----
    const releasedBefore = new Date(Date.now() - 90 * 86400_000).toISOString().slice(0, 10)
    const isTv = catalogType === 'tv'
    const catalog: Array<{ name: string; tmdbId: number }> = []
    const seen = new Set<string>()
    let catalogLabel = ''

    if (personName) {
      // 按演员收录：search/person 命中 → discover/movie with_cast 分页（热度序）
      let person: { id: number; name: string } | null = null
      try {
        person = await this.findPerson(personName)
      } catch (e: any) {
        return this.roundResult({ ok: false, message: `TMDB 搜索演员失败: ${String(e?.message || e).slice(0, 120)}`, startedAt })
      }
      if (!person || person.id <= 0) {
        return this.roundResult({ ok: false, message: `TMDB 未找到演员「${personName}」`, startedAt })
      }
      catalogLabel = `·${person.name}`
      await onStep(`演员命中: ${person.name}（tmdbId=${person.id}），片单=其参演电影（上映 <= ${releasedBefore}）`)
      for (let page = 1; catalog.length < fetchLimit && page <= 500; page++) {
        const list = await this.tmdbListPage('/3/discover/movie', {
          with_cast: String(person.id),
          sort_by: 'popularity.desc',
          language: 'zh-CN',
          include_adult: 'false',
          'primary_release_date.lte': releasedBefore,
          page: String(page)
        })
        if (list.length === 0) break
        for (const m of list) {
          const name = m.title
          if (!name || seen.has(name)) continue
          seen.add(name)
          catalog.push({ name, tmdbId: Number(m.id) || 0 })
          if (catalog.length >= fetchLimit) break
        }
        await new Promise(r => setTimeout(r, 300))
      }
    } else {
      // 全球热度片单（原 discover 分支）
      for (let page = 1; catalog.length < fetchLimit && page <= 500; page++) {
        const list = await this.tmdbListPage(isTv ? '/3/discover/tv' : '/3/discover/movie', {
          sort_by: 'popularity.desc',
          language: 'zh-CN',
          include_adult: 'false',
          [isTv ? 'first_air_date.lte' : 'primary_release_date.lte']: releasedBefore,
          page: String(page)
        })
        if (list.length === 0) break
        for (const m of list) {
          const name = isTv ? m.name : m.title
          if (!name || seen.has(name)) continue
          seen.add(name)
          catalog.push({ name, tmdbId: Number(m.id) || 0 })
          if (catalog.length >= fetchLimit) break
        }
        await new Promise(r => setTimeout(r, 300))
      }
    }

    if (catalog.length === 0) {
      return this.roundResult({ ok: false, message: 'TMDB 片单为空（discover 无返回）', startedAt })
    }
    await onStep(`片单拉取完成: ${catalogType}${catalogLabel} ${catalog.length} 部（首播/上映 <= ${releasedBefore}，按需上限 ${fetchLimit}）`)

    // ---- 2. 冷却过滤 ----
    const cooled = await this.keywordRepo.findRecentUsed(10)
    const afterCooldown = catalog.filter(c => !cooled.has(c.name))
    await onStep(`过滤: 冷却跳过 ${catalog.length - afterCooldown.length} 部，余 ${afterCooldown.length} 部`)

    // ---- 3. 库存过滤（share 表已有该作品的不再搜索） ----
    const afterInventory = afterCooldown.length ? await this.filterByInventory(afterCooldown, catalogType) : afterCooldown
    const pending = afterInventory.slice(0, batchBudget * batchSize)
    await onStep(
      `过滤: 库存跳过 ${afterCooldown.length - afterInventory.length} 部 / 待爬 ${afterInventory.length} 部，本轮预算 ${batchBudget} 批 × ${batchSize} = 取 ${pending.length} 部`,
      { cooldownSkipped: catalog.length - afterCooldown.length, inventorySkipped: afterCooldown.length - afterInventory.length, pending: pending.length }
    )
    if (pending.length === 0) {
      return this.roundResult({ ok: true, message: '本轮无待爬片单（全部被冷却/库存过滤）', startedAt, catalogSize: catalog.length, cooldownSkipped: catalog.length - afterCooldown.length, inventorySkipped: afterCooldown.length - afterInventory.length })
    }

    // ---- 4. 预算内分批执行 ----
    let totalImported = 0
    let totalDuplicate = 0
    let totalFailed = 0
    let executedBatches = 0
    const failedSamples: string[] = []
    let emptyBatches = 0
    let aborted = false

    for (let b = 0; b < pending.length; b += batchSize) {
      const batch = pending.slice(b, b + batchSize)
      const batchNo = Math.floor(b / batchSize) + 1

      // 每批一个真实任务行（后台爬取列表可见现场）
      const task = await panCrawlService.createTask('system', {
        mode: 'manual',
        keywords: batch.map(c => c.name),
        searchSuffix: '网盘',
        remark: `${TASK_REMARK_PREFIX}${catalogLabel} 批次${batchNo}`
      })
      const taskId = String((task as any).id ?? (task as any).task?.id)
      let imported = 0
      let duplicated = 0
      let failed = 0
      let processed = 0

      for (const [i, item] of batch.entries()) {
        const title = item.name
        const query = `${title} 网盘`
        try {
          const { keyword: kwRecord } = await this.keywordRepo.findOrCreate(title, 'auto', `tmdb_ingest_${taskId}`)
          await this.keywordRepo.updateLastUsed(kwRecord.id, taskId)

          const { links } = await panCrawlService.searchPanLinks(title, '网盘', MAX_LINKS_PER_TITLE)
          let created = 0
          for (const link of links) {
            const r = await panCrawlService.persistResource(taskId, title, query, link)
            if (r.created) created++
            else duplicated++
          }
          imported += created
          duplicated += links.length - created
          await this.keywordRepo.updateStats(kwRecord.id, { searchCount: 1, successCount: 1, linkCount: links.length, importCount: created })
        } catch (e: any) {
          failed++
          const msg = String(e?.message || e).slice(0, 160)
          failedSamples.push(`${title} | ${msg}`)
          try {
            const { keyword: kwRecord } = await this.keywordRepo.findOrCreate(title, 'auto', `tmdb_ingest_${taskId}`)
            await this.keywordRepo.updateStats(kwRecord.id, { searchCount: 1, successCount: 0, linkCount: 0, importCount: 0 })
          } catch { /* 统计失败不影响主流程 */ }
        }
        processed++
        await this.taskRepo.update(taskId, {
          processedKeywords: processed,
          successCount: processed - failed,
          failCount: failed,
          panLinkCount: imported + duplicated,
          extractedCount: imported + duplicated,
          importedCount: imported,
          duplicateCount: duplicated
        }).catch(() => {})
        if (i < batch.length - 1) await new Promise(r => setTimeout(r, MOVIE_INTERVAL_MS))
      }

      await this.taskRepo.update(taskId, {
        status: 'success',
        processedKeywords: processed,
        successCount: processed - failed,
        failCount: failed,
        importedCount: imported,
        duplicateCount: duplicated
      }).catch(() => {})
      executedBatches++
      totalImported += imported
      totalDuplicate += duplicated
      totalFailed += failed

      const batchSummary = `批次 ${batchNo}/${Math.min(batchBudget, Math.ceil(pending.length / batchSize))} 完成（${batch[0].name} ... ${batch[batch.length - 1].name}）: 入库 ${imported} / 重复 ${duplicated} / 失败 ${failed}，累计导入 ${totalImported}，任务行 ${taskId}`
      await onStep(batchSummary, { taskId, batchNo, imported, duplicate: duplicated, failed })
      if (failedSamples.length) {
        await onStep(`批次 ${batchNo} 失败样本: ${failedSamples.slice(-FAILED_SAMPLE_LIMIT).join('；')}`)
      }

      if (imported === 0) {
        emptyBatches++
        if (emptyBatches >= EMPTY_BATCH_ABORT) {
          aborted = true
          await onStep(`连续 ${EMPTY_BATCH_ABORT} 批零导入，本轮熔断`, { emptyBatches })
          break
        }
      } else {
        emptyBatches = 0
      }
    }

    const result = this.roundResult({
      ok: !aborted,
      message: aborted
        ? `连续 ${EMPTY_BATCH_ABORT} 批零导入熔断（已跑 ${executedBatches} 批）`
        : `本轮 ${executedBatches} 批完成`,
      startedAt,
      catalogSize: catalog.length,
      cooldownSkipped: catalog.length - afterCooldown.length,
      inventorySkipped: afterCooldown.length - afterInventory.length,
      pendingCount: pending.length,
      executedBatches,
      imported: totalImported,
      duplicate: totalDuplicate,
      failed: totalFailed,
      failedSamples
    })
    return result
  }

  /** 按名搜演员：TMDB 按 popularity 排序返回，优先 known_for_department=Acting 的第一个命中；查询失败抛错由调用方兜 */
  private async findPerson(name: string): Promise<{ id: number; name: string } | null> {
    const json = await tmdbMetaService.tmdbGet('/3/search/person', { query: name, language: 'zh-CN', include_adult: 'false' })
    const results: any[] = json?.results ?? []
    if (results.length === 0) return null
    const hit = results.find(r => r.known_for_department === 'Acting') ?? results[0]
    return { id: Number(hit.id) || 0, name: String(hit.name || name) }
  }

  /** 拉一页 TMDB 列表（失败重试一次，仍失败返回空数组=循环终止信号） */
  private async tmdbListPage(path: string, params: Record<string, string>): Promise<any[]> {
    try {
      const json = await tmdbMetaService.tmdbGet(path, params)
      return json?.results ?? []
    } catch (e: any) {
      await new Promise(r => setTimeout(r, 1500))
      try {
        const json = await tmdbMetaService.tmdbGet(path, params)
        return json?.results ?? []
      } catch (retryErr: any) {
        detailOnlyLogger.trace(`[TmdbIngest] ${path} 第 ${params.page ?? '?'} 页重试仍失败: ${retryErr?.message || retryErr}`)
        return []
      }
    }
  }

  /** 库存过滤：share 表 title 归一化命中或 tmdbMeta.tmdbId 命中（限 source=tmdb/缺省 + mediaType 对齐）即剔除 */
  private async filterByInventory(items: Array<{ name: string; tmdbId: number }>, catalogType: 'tv' | 'movie'): Promise<Array<{ name: string; tmdbId: number }>> {
    const existedNames = new Set<string>()
    const existedIds = new Set<string>()
    const mediaType = catalogType === 'tv' ? 'tv' : 'movie'
    const { default: ShareRepository } = await import('@/repository/ShareRepository')
    const shareRepository = new ShareRepository()
    for (let i = 0; i < items.length; i += INVENTORY_CHUNK) {
      const chunk = items.slice(i, INVENTORY_CHUNK + i)
      const rows = await shareRepository.findTmdbInventoryRows(
        chunk.map(c => normalizeTitle(c.name)),
        chunk.filter(c => c.tmdbId > 0).map(c => String(c.tmdbId)),
        mediaType
      )
      for (const r of rows) {
        if (r?.title) existedNames.add(normalizeTitle(String(r.title)))
        if (r?.metaId) existedIds.add(String(r.metaId))
      }
    }
    return items.filter(c => !existedNames.has(normalizeTitle(c.name)) && !existedIds.has(String(c.tmdbId)))
  }

  /** 查最近一条本类型任务行；running=true 限定运行中，否则不限状态取最新（schema 查询下沉 repository，原 db.query 已移除） */
  private async findLatestTaskRow(running: boolean): Promise<any | null> {
    const { default: PanCrawlTaskRepository } = await import('@/repository/PanCrawlTaskRepository')
    return new PanCrawlTaskRepository().findLatestTmdbBatch(running)
  }

  private parseBatchNo(remark: string | null | undefined): string {
    const m = String(remark || '').match(/批次(\d+)/)
    return m ? m[1] : '?'
  }

  private roundResult(partial: Partial<Omit<TmdbIngestRoundResult, 'message' | 'ok'>> & { ok: boolean; message: string; startedAt: number }): TmdbIngestRoundResult {
    const { startedAt, ...rest } = partial
    void startedAt
    return {
      catalogSize: 0,
      cooldownSkipped: 0,
      inventorySkipped: 0,
      pendingCount: 0,
      executedBatches: 0,
      imported: 0,
      duplicate: 0,
      failed: 0,
      failedSamples: [],
      elapsedMinutes: Math.round((Date.now() - startedAt) / 60000),
      ...rest,
      ok: partial.ok,
      message: partial.message
    }
  }
}

export const tmdbIngestService = new TmdbIngestService()
