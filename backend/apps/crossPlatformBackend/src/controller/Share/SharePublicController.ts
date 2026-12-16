/**
 * Share Public Controller - C 端公开读 13 端点（list/landingSummary/stats/platforms/suggest/works/workVersions/items/itemVersions/rank/detail/reportView/publicByHash）
 *
 * 自 ShareController 拆出（纯移动：方法体/装饰器/注释逐字保留）
 * Tags: ['资源分享']（by-hash 另加「公开」）
 */

import { responses, routeConfig, z } from 'koa-swagger-decorator'
import { Context } from 'koa'
import { ctxBody, ResponseCode } from '@/utils'
import { commonResponse, paginationData } from '@/controller/common'
import { shareService } from '@/service/Share/ShareService'
import { } from '@/service/Share/FilmService'
import { tmdbMetaService } from '@/service/Share/TmdbMetaService'
import { getErrorCode, getErrorMessage } from '@/types/controller'
import { normalizePositiveInt } from '@behind/common'
import { SHARE_STATUS } from '@/config/shareEnums'
import { detailOnlyLogger } from '@/config/log4j'

/** 公开聚合接口边缘缓存声明：仅共享缓存（CF）可存 5 分钟，无 max-age 浏览器不缓存。
 * 语义与 works SWR 5 分钟一致；实际生效需 CF 后台建 Cache Rule，未配置时零行为变化 */
const setEdgeCacheHeader = (ctx: Context) => ctx.set('Cache-Control', 'public, s-maxage=300')

class SharePublicController {
  /** 列表（公开） */
  @routeConfig({
    method: 'get',
    path: '/share/list',
    summary: '分享列表（公开浏览，仅爬取来源；仅返回有文件树的资源，支持 sort 排序）',
    tags: ['资源分享']
  })
  @responses(commonResponse({ data: paginationData(z.any(), true) }))
  async list(ctx: Context) {
    try {
      const q = ctx.query as any
      detailOnlyLogger.trace(`[ShareController.list] 请求参数: ${JSON.stringify(q)}`)
      const result = await shareService.list({
        current: normalizePositiveInt(q.current || q.page, 1),
        size: normalizePositiveInt(q.size, 20, 100),
        keyword: q.keyword,
        platform: q.platform,
        status: SHARE_STATUS.ONLINE,
        // FR-1 首页文件树门槛：公开列表仅出有树资源（管理端 adminList 不传，看全量）
        publicScope: true,
        // FR-4 排序：白名单在 service 层，非法值回落默认
        sort: q.sort,
        // 标签 AND 筛选：逗号分隔的标签 ID（资源需同时拥有全部标签）
        tagIds: q.tagIds ? String(q.tagIds).split(',').filter(Boolean) : undefined,
        // R5 TMDB 元数据筛选：genre 白名单校验在 service 层，年份 Number 强转
        genre: q.genre,
        country: q.country,
        yearFrom: q.yearFrom !== undefined ? Number(q.yearFrom) : undefined,
        yearTo: q.yearTo !== undefined ? Number(q.yearTo) : undefined
      })
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取分享列表成功', data: result })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: '获取分享列表失败', data: getErrorMessage(e) })
    }
  }

  /** 落地页聚合数据（公开）：背书统计+平台条一次拿齐，服务端 5 分钟缓存，毫秒级响应 */
  @routeConfig({
    method: 'get',
    path: '/share/landing-summary',
    summary: '落地页聚合数据（公开）：统计数字 + 平台条，进程内缓存 5 分钟',
    tags: ['资源分享']
  })
  @responses(commonResponse({
    data: z.object({
      stats: z.object({ totalShares: z.number(), movieCount: z.number() }),
      platforms: z.array(z.object({ platform: z.string(), count: z.number() }))
    })
  }))
  async landingSummary(ctx: Context) {
    try {
      const { stats, platforms } = await shareService.landingSummary()
      // 快照 stats 含 platformCount（供 /api/share/stats 复用），此处剥离保持 landing-summary 原有响应契约
      const result = { stats: { totalShares: stats.totalShares, movieCount: stats.movieCount }, platforms }
      setEdgeCacheHeader(ctx)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取落地页数据成功', data: result })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: '获取落地页数据失败', data: getErrorMessage(e) })
    }
  }

  /** 统计（公开）：C 端落地页信任背书数字 */
  @routeConfig({
    method: 'get',
    path: '/share/stats',
    summary: '资源统计（公开）：上架总数 / 覆盖平台数 / 影视条目匹配数',
    tags: ['资源分享']
  })
  @responses(commonResponse({ data: z.object({ totalShares: z.number(), platformCount: z.number(), movieCount: z.number() }) }))
  async stats(ctx: Context) {
    try {
      const result = await shareService.stats()
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取资源统计成功', data: result })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: '获取资源统计失败', data: getErrorMessage(e) })
    }
  }

  /** 平台筛选选项（公开）：库内实际有资源的平台 + 数量，动态生成筛选下拉 */
  @routeConfig({
    method: 'get',
    path: '/share/platforms',
    summary: '平台筛选选项（公开）：库内实际有资源的平台及数量',
    tags: ['资源分享']
  })
  @responses(commonResponse({ data: z.array(z.object({ platform: z.string(), count: z.number() })) }))
  async platforms(ctx: Context) {
    try {
      const result = await shareService.listPlatforms()
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取平台列表成功', data: result })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: '获取平台列表失败', data: getErrorMessage(e) })
    }
  }

  /** R6 搜索建议（公开）：输入防抖调用，仅回标题/海报/年份 */
  @routeConfig({
    method: 'get',
    path: '/share/suggest',
    summary: '搜索建议（公开）：按标题前 10 条去重建议',
    tags: ['资源分享']
  })
  @responses(commonResponse({ data: z.array(z.any()) }))
  async suggest(ctx: Context) {
    try {
      const data = await shareService.suggest(String((ctx.query as any).kw || ''))
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取搜索建议成功', data })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: '获取搜索建议失败', data: getErrorMessage(e) })
    }
  }

  /** R3 作品聚合列表（公开）：按 tmdbId 分组，每组代表行 + 版本数 */
  @routeConfig({
    method: 'get',
    path: '/share/works',
    summary: '作品聚合列表（公开）：同 tmdbId 资源聚合为作品，代表行=活链>有树>高浏览',
    tags: ['资源分享']
  })
  @responses(commonResponse({ data: paginationData(z.any(), true) }))
  async works(ctx: Context) {
    try {
      const q = ctx.query as any
      const data = await shareService.listWorks({
        current: normalizePositiveInt(q.current || q.page, 1),
        size: normalizePositiveInt(q.size, 20, 50),
        keyword: q.keyword,
        sort: q.sort,
        platform: q.platform,
        genre: q.genre,
        country: q.country,
        yearFrom: q.yearFrom !== undefined && q.yearFrom !== '' ? Number(q.yearFrom) : undefined,
        yearTo: q.yearTo !== undefined && q.yearTo !== '' ? Number(q.yearTo) : undefined,
        tagIds: q.tagIds ? String(q.tagIds).split(',').filter(Boolean) : undefined
      })
      setEdgeCacheHeader(ctx)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取作品列表成功', data })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: '获取作品列表失败', data: getErrorMessage(e) })
    }
  }

  /** R3 作品版本列表（公开）：同一作品全部资源版本 */
  @routeConfig({
    method: 'get',
    path: '/share/works/:tmdbId',
    summary: '作品版本列表（公开）：活链优先，含平台/码状态/健康状态',
    tags: ['资源分享']
  })
  @responses(commonResponse({ data: z.any() }))
  async workVersions(ctx: Context) {
    try {
      const data = await shareService.workVersions(ctx.params.tmdbId)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取作品版本成功', data })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '获取作品版本失败', data: getErrorMessage(e) })
    }
  }

  // ==================== item 化读路径（.docs/09-22/资源item化模型重构需求实现文档.md 步骤5）====================

  /** R3-item 首页聚合列表（公开）：share_item 按外部 ID+季分组，剧集按季出卡 */
  @routeConfig({
    method: 'get',
    path: '/share/items',
    summary: 'item 聚合列表（公开）：同外部 ID+季的资源聚合为条目卡，剧集按季出卡',
    tags: ['资源分享']
  })
  @responses(commonResponse({ data: paginationData(z.any(), true) }))
  async items(ctx: Context) {
    try {
      const q = ctx.query as any
      const data = await shareService.listItems({
        current: normalizePositiveInt(q.current || q.page, 1),
        size: normalizePositiveInt(q.size, 20, 50),
        keyword: q.keyword,
        sort: q.sort,
        platform: q.platform,
        genre: q.genre,
        country: q.country,
        yearFrom: q.yearFrom !== undefined && q.yearFrom !== '' ? Number(q.yearFrom) : undefined,
        yearTo: q.yearTo !== undefined && q.yearTo !== '' ? Number(q.yearTo) : undefined,
        tagIds: q.tagIds ? String(q.tagIds).split(',').filter(Boolean) : undefined,
        // 落地页随机作品区：只返回已正确匹配外部源的作品（t: 未匹配标题占位不出卡）
        matchedOnly: q.matchedOnly === true || q.matchedOnly === 'true' || q.matchedOnly === '1'
      })
      setEdgeCacheHeader(ctx)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取条目列表成功', data })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: '获取条目列表失败', data: getErrorMessage(e) })
    }
  }

  /** R3-item 组版本列表（公开）：同一条目的全部资源版本 */
  @routeConfig({
    method: 'get',
    path: '/share/items/versions/:groupKey',
    summary: '条目版本列表（公开）：同一条目全部资源版本，活链优先',
    tags: ['资源分享']
  })
  @responses(commonResponse({ data: z.any() }))
  async itemVersions(ctx: Context) {
    try {
      const data = await shareService.itemVersions(decodeURIComponent(ctx.params.groupKey))
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取条目版本成功', data })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '获取条目版本失败', data: getErrorMessage(e) })
    }
  }

  /** R7 榜单（公开）：hot 热度榜 / weekly 近一周上新 */
  @routeConfig({
    method: 'get',
    path: '/share/rank',
    summary: '资源榜单（公开）：type=hot 热度榜（默认）/ weekly 近 7 天上新',
    tags: ['资源分享']
  })
  @responses(commonResponse({ data: z.array(z.any()) }))
  async rank(ctx: Context) {
    try {
      const q = ctx.query as any
      const data = await shareService.rank(q.type === 'weekly' ? 'weekly' : 'hot', Number(q.limit) || 20)
      ctx.set('Cache-Control', 'no-store')
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取榜单成功', data })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: '获取榜单失败', data: getErrorMessage(e) })
    }
  }

  /** 详情（公开） */
  @routeConfig({
    method: 'get',
    path: '/share/detail/:id',
    summary: '分享详情（公开，viewCount +1）',
    tags: ['资源分享']
  })
  async detail(ctx: Context) {
    try {
      const id = ctx.params.id
      const data = await shareService.detail(id)
      // TMDB 惰性富化：fire-and-forget，不影响响应耗时；内部已吞异常记日志（PanCrawl void 先例）
      void tmdbMetaService.enrichShareLazy(data as any).catch(err => {
        detailOnlyLogger.error(`[ShareController.detail] TMDB 惰性富化异常: ${err?.message || err}`)
      })
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取详情成功', data })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '获取详情失败', data: null })
    }
  }

  /** 浏览上报（公开）：详情页/作品页实测浏览时显式计数，读接口不再隐式 +1 */
  @routeConfig({
    method: 'post',
    path: '/share/view/:id',
    summary: '浏览上报（公开）：viewCount +1（详情页/作品页显式调用）',
    tags: ['资源分享']
  })
  @responses(commonResponse({ data: z.null() }))
  async reportView(ctx: Context) {
    try {
      await shareService.reportView(ctx.params.id)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '浏览计数成功', data: null })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '浏览计数失败', data: null })
    }
  }

  /** 公开访问 — 按 urlHash 查询（无鉴权） */
  @routeConfig({
    method: 'get',
    path: '/share/public/by-hash/:urlHash',
    summary: '公开访问 — 通过 urlHash 查询分享（无鉴权）',
    tags: ['资源分享', '公开']
  })
  async publicByHash(ctx: Context) {
    try {
      const urlHash = ctx.params.urlHash
      if (!urlHash || !/^[a-f0-9]{64}$/.test(urlHash)) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.BAD_REQUEST, msg: 'urlHash 不合法', data: null })
        return
      }
      const record = await shareService.publicViewByHash(urlHash)
      if (!record) {
        // 不区分「不存在」与「已下架」，统一 404，避免攻击者通过枚举 id/urlHash 判断哪些存在
        ctx.body = ctxBody({ success: false, code: ResponseCode.NOT_FOUND, msg: '分享不存在或已下架', data: null })
        return
      }
      const json = record.toJSON()
      // TMDB 惰性富化：C 端公开页同样触发（fire-and-forget）
      void tmdbMetaService.enrichShareLazy(json as any).catch(err => {
        detailOnlyLogger.error(`[ShareController.publicByHash] TMDB 惰性富化异常: ${err?.message || err}`)
      })
      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: '查询成功',
        data: {
          id: json.id,
          title: json.title,
          url: json.url,
          extractCode: json.extractCode,
          platform: json.platform,
          /** 链接健康状态：0=未检测 / 1=有效 / 2=失效（C 端渲染"已失效"角标）/ 3=检测异常 */
          linkStatus: json.linkStatus ?? 0,
          /** 最后一次复检时间（角标 tooltip 显示检测新鲜度） */
          linkCheckedAt: json.linkCheckedAt ?? null,
          viewCount: (json.viewCount || 0) + 1,
          /** TMDB 影视元数据（C 端海报墙/影片信息；首次访问可能为 null，下次请求带出） */
          tmdbMeta: json.tmdbMeta ?? null,
          createdAt: json.createdAt
        }
      })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: e?.message || '查询失败', data: null })
    }
  }

}

export { SharePublicController }
