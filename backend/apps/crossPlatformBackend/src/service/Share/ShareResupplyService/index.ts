/**
 * 失效自动换源 Service（R1）
 *
 * 候选集：linkStatus=2（链检确认失效）+ sourceType=crawl + tmdbMeta.tmdbId 非空 + 非冷却期。
 * 换源动作：以 TMDB 官方标题（+平台 searchSuffix）单页搜索 → extractPanLinks →
 * persistResource 既有管线（验活拦截/弃码复测/建树/TMDB 富化/urlHash 去重/默认打标）入库为
 * 【新 share 行】——多版本并存（规划决策点 3），旧行不动（失效角标由链检维护，聚合展示由 R3 兑现）。
 * 找到第 1 条入库成功且验活有效的新链接即收手（换源语义是"找到可用替代"，非全量收录）。
 * 冷却：cron_config key=resupply_state，{ lastTriedAt: { [shareId]: iso } }，无论成败都推进——
 * 搜不到新源的标题短期重试也是白打搜索请求。
 * 来源：.docs/09-10/攒点工具需求开发文档.md §5.1
 */
import ShareRepository from '@/repository/ShareRepository'
import CronConfigRepository from '@/repository/CronConfigRepository'
import { panCrawlService } from '@/service/PanCrawl/PanCrawlService'
import { LINK_STATUS , PLATFORM_SEARCH_SUFFIX, type SharePlatform} from '@/config/shareEnums'
import { info as logInfo } from '@/config/log4j'

export const RESUPPLY_COOLDOWN_DAYS = 7
const STATE_KEY = 'resupply_state'

/** 平台 → 搜索后缀（同平台优先换源） */

export interface ResupplyCandidate {
  id: string
  title: string
  platform: string
  tmdbTitle: string | null
}

export interface ResupplyItemResult {
  shareId: string
  title: string
  ok: boolean
  newShareId?: string
  detail: string
}

export interface ResupplyBatchReport {
  candidates: number
  attempted: number
  succeeded: number
  items: ResupplyItemResult[]
}

export default class ShareResupplyService {
  private configRepo = new CronConfigRepository()
  private shareRepo = new ShareRepository()

  /** 冷却期内的 shareId 集合（应用层过滤，零 DDL） */
  private async getCooledIds(): Promise<Set<string>> {
    const state = await this.configRepo.getJson<{ lastTriedAt?: Record<string, string> }>(STATE_KEY, {})
    const now = Date.now()
    const cooled = new Set<string>()
    for (const [shareId, iso] of Object.entries(state.lastTriedAt || {})) {
      if (now - new Date(iso).getTime() < RESUPPLY_COOLDOWN_DAYS * 86400000) cooled.add(shareId)
    }
    return cooled
  }

  private async markTried(shareId: string): Promise<void> {
    const state = await this.configRepo.getJson<{ lastTriedAt?: Record<string, string> }>(STATE_KEY, {})
    const next = { ...state, lastTriedAt: { ...(state.lastTriedAt || {}), [shareId]: new Date().toISOString() } }
    await this.configRepo.setJson(STATE_KEY, next, '失效换源冷却状态（R1）')
  }

  /** 候选集：失效 + crawl 来源 + 有 TMDB 元数据，排除冷却期与脏标题（只读） */
  async findCandidates(limit: number): Promise<ResupplyCandidate[]> {
    const cooled = await this.getCooledIds()
    const rows = await this.shareRepo.findResupplyCandidates(200)
    // 脏标题过滤放应用层：tmdbTitle 超 40 字或含 SEO 噪声词的搜索价值低，剔除
    const DIRTY_TITLE = /下载|百度云|网盘|高清电影|www\./
    return rows
      .map(r => r.get({ plain: true }) as any)
      .filter(r => !cooled.has(String(r.id)))
      .map(r => ({
        id: String(r.id),
        title: String(r.title || ''),
        platform: String(r.platform || ''),
        tmdbTitle: r.tmdbMeta?.title ? String(r.tmdbMeta.title) : null
      }))
      .filter(c => {
        const title = c.tmdbTitle || c.title
        return title.length <= 40 && !DIRTY_TITLE.test(title)
      })
      .slice(0, limit)
  }

  /** 单条换源：搜同平台替代链接，走 persistResource 管线入库为新行（多版本并存） */
  async resupplyOne(candidate: ResupplyCandidate): Promise<ResupplyItemResult> {
    const base = { shareId: candidate.id, title: candidate.tmdbTitle || candidate.title }
    const title = (candidate.tmdbTitle || candidate.title || '').trim()
    if (!title) {
      await this.markTried(candidate.id)
      return { ...base, ok: false, detail: '标题为空，跳过' }
    }
    const searchSuffix = PLATFORM_SEARCH_SUFFIX[candidate.platform as SharePlatform]

    try {
      const { query, links } = await panCrawlService.searchPanLinks(title, searchSuffix)
      if (!links.length) {
        await this.markTried(candidate.id)
        return { ...base, ok: false, detail: `搜索无网盘链接（query=${query.slice(0, 60)}）` }
      }

      for (const link of links) {
        // persistResource 自带：规范化/urlHash 去重/验活拦截（INVALID 丢弃）/建树/TMDB 富化
        const { share, created } = await (panCrawlService as any).persistResource(
          'resupply', title, query, link
        )
        if (created && share && Number((share as any).linkStatus) !== LINK_STATUS.INVALID) {
          await this.markTried(candidate.id)
          logInfo(`[ShareResupplyService] 换源成功: ${candidate.id}(${candidate.platform}) -> 新行 ${(share as any).id} url=${(share as any).url}`)
          return { ...base, ok: true, newShareId: (share as any).id, detail: `新源已入库（尝试 ${links.length} 条取首条有效）` }
        }
      }
      await this.markTried(candidate.id)
      return { ...base, ok: false, detail: `搜索到 ${links.length} 条链接但全部重复或未通过验活` }
    } catch (e: any) {
      // 搜索/网络异常也记冷却：换源失败不该在下一轮立刻重打搜索
      await this.markTried(candidate.id)
      return { ...base, ok: false, detail: `换源异常: ${String(e?.message || e).slice(0, 120)}` }
    }
  }

  /** 批量换源入口（job 调用）：候选 → 逐条换源 → 报告 */
  async resupplyBatch(batchLimit = 3): Promise<ResupplyBatchReport> {
    const candidates = await this.findCandidates(Math.max(1, batchLimit))
    const report: ResupplyBatchReport = { candidates: candidates.length, attempted: 0, succeeded: 0, items: [] }
    for (const candidate of candidates) {
      report.attempted += 1
      const item = await this.resupplyOne(candidate)
      if (item.ok) report.succeeded += 1
      report.items.push(item)
    }
    logInfo(`[ShareResupplyService] 本轮换源完成: 候选 ${report.candidates}，成功 ${report.succeeded}`)
    return report
  }
}

export const shareResupplyService = new ShareResupplyService()
