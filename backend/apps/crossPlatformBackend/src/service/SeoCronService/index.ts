import ShareRepository from '@/repository/ShareRepository'
import { SEO_SHARE_DETAIL_LIMIT, STATIC_PATHS } from '@/service/Share/SeoSitemapService'
import { SeoRepository, type PushLogQuery } from '@/repository/SeoRepository'
import { warn } from '@/config/log4j'
import {
  pushToBing,
  pushToIndexNow,
  pushToYandex,
  pushToBaidu,
  pingGoogleSitemap,
  acquireSlot,
  withRetry
} from '@/utils/seo'

/**
 * 支持的搜索引擎推送引擎类型
 */
export type SeoEngine = 'bing' | 'indexnow' | 'yandex' | 'google_sitemap' | 'baidu'

/**
 * 单个引擎推送结果
 */
export interface EnginePushResult {
  /** 引擎标识 */
  engine: SeoEngine
  /** 成功推送的 URL 数 */
  ok: number
  /** 失败的 URL 数 */
  fail: number
  /** 该引擎耗时（毫秒） */
  durationMs: number
  /** 错误信息（如有） */
  error?: string
}

/**
 * 全量 Cron 推送汇总结果
 */
export interface CronPushSummary {
  /** 本次推送的 URL 总数（去重后） */
  totalUrls: number
  /** 各引擎推送结果明细 */
  engines: EnginePushResult[]
  /** 全流程总耗时（毫秒） */
  durationMs: number
}

/**
 * SEO Cron Service
 *
 * 处理 Vercel Cron 触发的批量 URL 推送逻辑：
 * - 收集待推送 URL（静态 URL + DB 活跃 URL）
 * - 串行调度 Bing / IndexNow / Yandex / Google Sitemap 四通道
 * - 调用限流（acquireSlot）+ 失败重试（withRetry）
 * - 落库推送日志（seo_push_log 表）
 *
 * 严格遵循 backend-service-dev skill：
 * - 业务错误通过 throw new Error() 抛出（由 Controller 转为业务异常码）
 * - 单例导出 `seoCronService`
 * - 方法具备完整 JSDoc 注释
 * - 不直接处理 HTTP 响应
 * - 数据访问全部通过 SeoRepository
 */
export class SeoCronService {
  /**
   * 收集所有可推送的 URL
   *
   * 来源：
   * 1. 静态 URL：首页、落地页、欢迎页（硬编码 + env 站点 baseUrl）
   * 2. DB 里的活跃 URL：seo_url_list 表中 isActive=1 的记录
   *
   * 去重后返回，DB 拉取失败不影响静态 URL 推送。
   *
   * @returns 去重后的 URL 列表
   */
  /**
   * 站点域名清单（单一 env 源，与 SeoSitemapService.resolveSiteBases 同一口径）。
   *
   * - `PUBLIC_BASE_URL`（必填）：主站 www，缺失即整体失败——禁止占位域名污染搜索引擎
   * - `PUBLIC_BASE_URL_SECONDARY`（可选）：第二站点 zandian，未配置则只推主站
   */
  private resolveSiteBases(): string[] {
    const primary = process.env.PUBLIC_BASE_URL
    if (!primary) {
      throw new Error('PUBLIC_BASE_URL 未配置，SEO 推送无法确定站点域名（已中止，不推送占位域名）')
    }
    const secondary = process.env.PUBLIC_BASE_URL_SECONDARY
    return secondary ? [primary, secondary] : [primary]
  }

  /**
   * 收集全部站点的待推送 URL（按站点分组）。
   *
   * 每个站点的 URL 集合相同（静态页 + 活跃页 + 资源详情），只是域名前缀不同；
   * 库数据只查一遍，再按站点分别拼绝对地址——避免两站重复查库。
   *
   * @returns 站点根 → 该站点的去重 URL 列表
   */
  async collectUrlsBySite(): Promise<Array<{ siteBase: string; urls: string[] }>> {
    const siteBases = this.resolveSiteBases()
    const paths: string[] = []

    // 1. 静态 URL（口径与 sitemap 同源：SeoSitemapService.STATIC_PATHS，
    //    2026-11-13 由硬编码 3 条改为共用 7 条——landing/welcome 与 share 三页互有遗漏已统一）
    paths.push(...STATIC_PATHS)

    // 2. DB 里的活跃 URL（公开简历 / 模板等；已是绝对地址，直接进主站清单）
    const activeUrls: string[] = []
    try {
      const active = await SeoRepository.getActiveUrls()
      activeUrls.push(...active.map((u) => u.url))
    } catch (err) {
      // DB 失败不影响静态 URL 推送（仅警告）
      warn('[seo] Failed to fetch active URLs:', err)
    }

    // 3. 资源详情页全量（2026-10-22 扩全量推送：此前只推 3 条静态页，
    //    3.7 万资源详情从未进推送；与 sitemap 共用同一上限常量，避免两侧口径再次漂移）
    const detailPaths: string[] = []
    try {
      const shares = await new ShareRepository().listSitemapShares(SEO_SHARE_DETAIL_LIMIT)
      detailPaths.push(...shares.map((r) => `/share/detail/${r.id}`))
    } catch (err) {
      warn('[seo] Failed to fetch share detail URLs:', err)
    }

    // 4. 按站点拼绝对地址（主站额外并入 activeUrls 的绝对地址）
    //    P5 SEO D4：与 sitemap 同源扩三语形态（/en/ /ja/；zh 无前缀）
    const localePrefixes = ['', '/en', '/ja']
    return siteBases.map((siteBase, index) => {
      const localizedPath = (prefix: string, p: string): string =>
        p === '/' ? (prefix ? `${siteBase}${prefix}/landing` : `${siteBase}/`) : `${siteBase}${prefix}${p}`
      const urls = [
        ...paths.flatMap((p) => localePrefixes.map(prefix => localizedPath(prefix, p))),
        ...detailPaths.flatMap((p) => localePrefixes.map(prefix => `${siteBase}${prefix}${p}`)),
        ...(index === 0 ? activeUrls : [])
      ]
      return { siteBase, urls: Array.from(new Set(urls)) }
    })
  }

  /**
   * 推送到单个搜索引擎
   *
   * 流程：acquireSlot 限流 → withRetry 重试包装 → 调用对应引擎 → 返回结果
   * 任意异常都被捕获并转换为失败结果，确保不影响后续引擎推送。
   *
   * @param engine 引擎标识
   * @param urls 待推送 URL 列表
   * @param siteBase 该批 URL 所属站点根（引擎按站点传 host / site / sitemap 地址）
   * @returns 单引擎推送结果（包含成功/失败/耗时）
   */
  private async pushToEngine(
    engine: SeoEngine,
    urls: string[],
    siteBase: string
  ): Promise<EnginePushResult> {
    const start = Date.now()
    try {
      await acquireSlot(engine)

      let result: {
        ok: number
        fail: number
        status?: number
        /** 引擎失败原因（indexnow/baidu 返回 message；bing/yandex 返回 errors[]）——2026-11-13 透传落 errorMsg */
        message?: string
        errors?: Array<{ message?: string }>
      }
      switch (engine) {
        case 'bing':
          result = await withRetry(() =>
            pushToBing(
              process.env.BING_WEBMASTER_API_KEY || '',
              siteBase,
              urls
            )
          )
          break
        case 'indexnow':
          result = await withRetry(() =>
            pushToIndexNow(
              process.env.INDEXNOW_KEY || '',
              // key 文件必须挂在被推送的域名下（两站各自部署同一份 public 产物，文件都在）
              `${siteBase}/${process.env.INDEXNOW_KEY || ''}.txt`,
              new URL(siteBase).host,
              urls
            )
          )
          break
        case 'yandex':
          result = await withRetry(() =>
            pushToYandex(
              process.env.YANDEX_OAUTH_TOKEN || '',
              process.env.YANDEX_USER_ID || '',
              process.env.YANDEX_HOST_ID || '',
              urls
            )
          )
          break
        case 'google_sitemap': {
          const r = await withRetry(() =>
            pingGoogleSitemap(
              `${siteBase}/sitemap.xml`
            )
          )
          // Google sitemap ping 一次只 ping 整个 sitemap，归一化为 ok/fail 二元结果
          result = { ok: r.success ? 1 : 0, fail: r.success ? 0 : 1 }
          break
        }
        case 'baidu':
          result = await withRetry(() =>
            pushToBaidu(
              new URL(siteBase).host,
              process.env.BAIDU_PUSH_TOKEN || '',
              urls
            )
          )
          break
        default: {
          // 兜底：未知引擎类型，视为全失败
          const exhaustiveCheck: never = engine
          throw new Error(`Unsupported SEO engine: ${(exhaustiveCheck as string)}`)
        }
      }

      // 失败原因透传：引擎返回的 message 优先，其次 errors[] 前 3 条（空 key / HTTP 状态等）
      const reason =
        result.message ||
        (result.errors?.length
          ? result.errors
              .slice(0, 3)
              .map((e) => e?.message || '')
              .filter(Boolean)
              .join(' | ')
          : '') ||
        undefined
      return {
        engine,
        ok: result.ok,
        fail: result.fail,
        durationMs: Date.now() - start,
        error: reason
      }
    } catch (err: any) {
      return {
        engine,
        ok: 0,
        fail: urls.length,
        durationMs: Date.now() - start,
        error: err?.message || String(err)
      }
    }
  }

  /**
   * 主入口：触发全量推送
   *
   * 流程：
   * 1. 收集 URL（静态 + DB），按站点分组
   * 2. 逐站点 × 逐引擎串行执行推送（每站独立走一遍引擎，引擎按站点传 host/site）
   * 3. 每个「站点 × 引擎」完成后落库一条 seo_push_log 记录
   * 4. 返回汇总结果给 Controller
   *
   * 串行执行原因：避免瞬时高并发触发搜索引擎限流（acquireSlot 已做令牌桶限流）。
   *
   * @param triggerType 触发来源（cron / manual / content_change）
   * @param engines 指定要推送的引擎列表，默认全量推送（google_sitemap 已从默认移除——
   *                Google ping 端点 2023 年废弃，恒 fail 只会刷日志；Google 覆盖走 GSC 人工提交 sitemap）
   * @returns 推送汇总（URL 总数 + 各引擎明细 + 总耗时）
   */
  async runCronPush(
    triggerType: 'cron' | 'manual' | 'content_change' = 'cron',
    engines: SeoEngine[] = ['bing', 'indexnow', 'yandex', 'baidu']
  ): Promise<CronPushSummary> {
    const siteGroups = await this.collectUrlsBySite()
    return this.pushSiteGroups(triggerType, engines, siteGroups)
  }

  /**
   * 对给定站点分组逐引擎推送（工作流 seoPushEngines 节点复用入口，2026-10-22 拆分）。
   *
   * 与 runCronPush 唯一差别：URL 由调用方传入（可来自上游 seoCollectUrls 节点）。
   * 单站点的平铺 URL 列表会被包成一个分组（siteBase 取主站），保持旧调用方兼容。
   *
   * @param siteGroups 站点根 → URL 列表；传平铺数组时按主站处理
   */
  async pushSiteGroups(
    triggerType: 'cron' | 'manual' | 'content_change',
    engines: SeoEngine[],
    siteGroups: Array<{ siteBase: string; urls: string[] }>
  ): Promise<CronPushSummary> {
    const start = Date.now()
    /** 对外汇总：按引擎合并，避免双站点把「成功引擎数」的分母翻倍 */
    const results: EnginePushResult[] = []
    const byEngine = new Map<SeoEngine, EnginePushResult>()
    let totalUrls = 0

    // 逐站点 × 逐引擎串行（避免瞬时高并发）
    for (const group of siteGroups) {
      totalUrls += group.urls.length
      for (const engine of engines) {
        const result = await this.pushToEngine(engine, group.urls, group.siteBase)
        const merged = byEngine.get(engine)
        if (!merged) {
          byEngine.set(engine, { ...result })
        } else {
          merged.ok += result.ok
          merged.fail += result.fail
          merged.durationMs += result.durationMs
          if (result.error && !merged.error) merged.error = result.error
        }

        // 落库日志（日志落库失败不影响推送主流程）
        try {
          await SeoRepository.createPushLog({
            triggerType,
            engine,
            urlCount: group.urls.length,
            successCount: result.ok,
            failCount: result.fail,
            // 截断前 100 条（schema 列注释口径）：全量 join ≈MB 级必超 TEXT 64KB，
            // strict 模式 Data too long 曾致日志 22 天断更（2026-11-13 修复）；全量计数看 urlCount
            urlList: group.urls.slice(0, 100).join('\n'),
            errorMsg: result.error || null,
            durationMs: result.durationMs
          })
        } catch (err) {
          warn(`[seo] Failed to save push log for ${engine}@${group.siteBase}:`, err)
        }
      }
    }

    results.push(...byEngine.values())
    return {
      totalUrls,
      engines: results,
      durationMs: Date.now() - start
    }
  }

  /**
   * 对给定 URL 列表逐引擎推送（旧签名兼容：单站点平铺列表，归主站）。
   * 新代码请用 pushSiteGroups 以支持多站点。
   */
  async pushUrls(
    triggerType: 'cron' | 'manual' | 'content_change',
    engines: SeoEngine[],
    urls: string[]
  ): Promise<CronPushSummary> {
    return this.pushSiteGroups(triggerType, engines, [
      { siteBase: this.resolveSiteBases()[0], urls }
    ])
  }

  /**
   * 增量推送：资源上架/恢复时立即推送该资源的 URL（2026-11-20 收录优化④）。
   *
   * 背景：每日 cron 只推全量，新上架资源要等到次日 06:00 才进索引队列。
   * 本方法只推**这一批**路径，逐站点拼绝对地址，触发类型记 `content_change`。
   *
   * 引擎只推 IndexNow + 百度：这两条是「新增内容即时通知」通道；
   * Bing/Yandex 走 IndexNow 覆盖，Google 走 GSC（ping 端点已废弃）。
   *
   * 失败不抛错——推送是增强手段，不该让上架主流程失败（调用方 fire-and-forget）。
   *
   * @param paths 站点相对路径（如 `/share/detail/<id>`）
   * @returns 推送汇总；路径为空时直接返回零结果
   */
  async pushNewContent(paths: string[]): Promise<CronPushSummary> {
    const unique = Array.from(new Set(paths.filter(Boolean)))
    if (!unique.length) {
      return { totalUrls: 0, engines: [], durationMs: 0 }
    }
    const siteGroups = this.resolveSiteBases().map((siteBase) => ({
      siteBase,
      urls: unique.map((p) => `${siteBase}${p}`)
    }))
    return this.pushSiteGroups('content_change', ['indexnow', 'baidu'], siteGroups)
  }

  /**
   * 推送日志分页查询（2026-10-26 分层整改 B3：controller 直调 repository 违反 §8.1，
   * 收敛为 service 转发；SEO 查询类职责与推送同域内聚于本 service）
   */
  async findPushLogList(
    current: number,
    size: number,
    filters: PushLogQuery
  ) {
    return SeoRepository.findPushLogList(current, size, filters)
  }

  /**
   * 添加/更新待推送 URL（同 B3：转发 repository，controller 不再直调）
   */
  async upsertUrl(url: string, source?: string) {
    return SeoRepository.upsertUrl(url, source)
  }
}

/**
 * Service 单例导出
 * Controller 通过该单例调用业务方法
 */
export const seoCronService = new SeoCronService()