/**
 * Share Meta Admin Controller - 后台元数据管理 13 端点：AI 审查 + 刮削 4 端点（adminAiReview/TmdbEnrichByIds/MetaEnrichOne/TmdbEnrichBatch）
 * + 元数据绑定/搜索/配置 9 端点（TmdbSearch/TmdbSearchAll/ManualBind/SetPrimaryItem/CustomBind/Unbind/TmdbConfigGet/Update/Test）
 *
 * 自 ShareController 拆出（纯移动：方法体/装饰器/注释/中间件挂载逐字保留）
 * Tags: ['资源分享-后台']，jwtMust + roleMust('admin') 挂载原样
 */

import { body, middlewares, routeConfig, z } from 'koa-swagger-decorator'
import { META_SOURCES } from '@zandian/contracts'
import { Context } from 'koa'
import { ctxBody, ResponseCode } from '@/utils'
import { tmdbMetaService } from '@/service/Share/TmdbMetaService'
import { metaMatchService, type RebindFieldMask } from '@/service/Share/MetaMatchService'
import { shareRematchBatchService, REMATCH_BATCH_LIMIT, normalizeRematchFieldMask } from '@/service/Share/RematchBatchService'
import { frameCoverBatchService, FRAME_COVER_BATCH_LIMIT } from '@/service/Share/FrameCoverService/FrameCoverBatchService'
import { isMetaSource, providers } from '@/service/Share/MetaProvider'
import { jwtMust } from '@/middleware'
import { roleMust } from '@/middleware/permission'
import { getErrorCode, getErrorMessage } from '@/types/controller'
import type { KoaContextWithUser } from '@/types'
import db from '@/config/db'
import { aiReviewService } from '@/service/Share/AiReviewService'
import { identifyTitle } from '@/service/Share/AiReviewService/titleIdentify'
import { buildTreeEvidenceText } from '@/service/Share/AiReviewService/treeEvidence'
import { detectTreeContentKind } from '@/service/Share/AiReviewService/treeKind'
import { shareService } from '@/service/Share/ShareService'

class ShareMetaAdminController {
  // ========== 后台管理：TMDB 富化 ==========

  /** 后台按 IDs 批量富化（管理端多选操作；异步任务，进度走 WS share:tmdb-enrich:{jobId}:*） */

  /**
   * 单资源 AI 识别（2026-10-05）：定向触发 LLM 审查（engine=llm），异步执行——
   * 立即返回 runId，进度/汇总经 WS share:ai-review:<runId>:progress|finished 推送。
   * 运行互斥：已有 AI 审查任务进行中抛错（success=false + msg，前端提示稍后再试）。
   * ids 定向语义与 AiReviewService.runBatch 一致：可救回 failed / content_blocked 等历史行
   */
  @routeConfig({
    method: 'post',
    path: '/admin/share/ai-review/:id',
    summary: '单资源 AI 识别：定向触发 LLM 审查（异步，runId 供 WS 进度订阅）',
    tags: ['资源分享-后台']
  })
  @middlewares([jwtMust, roleMust('admin')])
  async adminAiReview(ctx: Context) {
    try {
      const shareId = String(ctx.params.id || '')
      if (!/^[0-9a-f]{32}$/i.test(shareId)) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.BAD_REQUEST, msg: '资源 ID 格式非法', data: null })
        return
      }
      const userId = String((ctx as KoaContextWithUser).decode?.id || '') || undefined
      const run = await aiReviewService.startForIds([shareId], { engine: 'llm', userId })
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: 'AI 识别已开始', data: run })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.CONFLICT || ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || 'AI 识别触发失败', data: null })
    }
  }

  /**
   * TMDB 重匹配步骤 1：LLM 识别标准片名（2026-12-04）。
   * 只识别不写库；同时返回作品组解析出的资源/边列表，供弹窗展示作用范围与字段勾选。
   */
  @routeConfig({
    method: 'post',
    path: '/admin/share/work/tmdb-identify',
    summary: '作品卡右键重匹配：LLM 识别片名 + 解析作品组资源',
    tags: ['资源分享-后台']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @body(z.object({
    groupKey: z.string().optional(),
    shareId: z.string().regex(/^[0-9a-f]{32}$/i).optional()
  }))
  async adminWorkTmdbIdentify(ctx: Context) {
    try {
      const { groupKey, shareId: inputShareId } = ctx.parsed?.body as any
      let scope: any = null
      let shareId = inputShareId as string | undefined
      if (!shareId && groupKey) {
        // 未识别作品（t: 组）可能没有任何 share_item 边，作品组解析会 404；
        // 此时用卡片传入的代表资源 id 做单资源识别，不让 LLM 辅助链路整体失败。
        try {
          scope = await shareService.resolveShareIdsByWorkKey(String(groupKey))
          shareId = scope.representativeShareId ?? undefined
        } catch {
          // 作品组暂无绑定条目：保留 inputShareId 兜底，scope 维持 null
        }
      }
      if (!shareId) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.BAD_REQUEST, msg: '缺少 groupKey 或 shareId', data: null })
        return
      }
      const share = await (db.models.Share as any).findOne({
        where: { id: shareId },
        attributes: ['id', 'title', 'platform', 'fileTree', 'tmdbMeta']
      })
      if (!share) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.NOT_FOUND ?? 404, msg: '资源不存在', data: null })
        return
      }
      const tree = share.fileTree?.tree ?? null
      const identification = await identifyTitle({
        title: String(share.title ?? ''),
        platform: String(share.platform ?? ''),
        treeEvidenceText: buildTreeEvidenceText(tree, String(share.title ?? '')),
        treeKind: detectTreeContentKind(tree)
      })
      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: '识别完成',
        data: {
          workKey: scope?.workKey ?? null,
          shareIds: scope?.shareIds ?? [shareId],
          edges: scope?.edges ?? [],
          shareId,
          title: share.title ?? null,
          tmdbMeta: share.tmdbMeta ?? null,
          identification
        }
      })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '片名识别失败', data: null })
    }
  }

  /**
   * TMDB 重匹配步骤 2：按字段勾选写回（2026-12-04）。
   * 外部详情在事务外取齐，share/item/edge/purge 全部在一个事务里，失败整体回滚。
   */
  @routeConfig({
    method: 'post',
    path: '/admin/share/meta-rebind',
    summary: 'TMDB 重匹配：按 fieldMask 勾选写回作品与网盘资源绑定',
    tags: ['资源分享-后台']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @body(z.object({
    shareIds: z.array(z.string().regex(/^[0-9a-f]{32}$/i)).min(1).max(200),
    items: z.array(z.object({
      source: z.enum(META_SOURCES).optional(),
      externalId: z.number().int().positive(),
      mediaType: z.enum(['movie', 'tv', 'game', 'book'])
    })).min(1).max(10),
    fieldMask: z.object({
      item: z.array(z.string()).optional(),
      edge: z.array(z.string()).optional(),
      share: z.array(z.string()).optional()
    }),
    edgePatches: z.array(z.object({
      edgeId: z.string().nonempty(),
      evidence: z.any().optional(),
      contentConfidence: z.number().nullable().optional(),
      status: z.number().int().optional()
    })).optional(),
    purgeForeignWorks: z.boolean().optional(),
    manualMatch: z.boolean().optional(),
    overwriteShareTitle: z.boolean().optional(),
    searchQuery: z.string().optional()
  }))
  async adminMetaRebind(ctx: Context) {
    try {
      const input = ctx.parsed?.body as any
      const result = await metaMatchService.rebindWithMask(input.shareIds, input.items, input.fieldMask, {
        purgeForeignWorks: input.purgeForeignWorks === true,
        manualMatch: input.manualMatch === true,
        overwriteShareTitle: input.overwriteShareTitle === true,
        edgePatches: input.edgePatches,
        operatorId: String((ctx as KoaContextWithUser).decode?.id || '') || undefined,
        searchQuery: input.searchQuery
      })
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: 'TMDB 重匹配已应用', data: result })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || 'TMDB 重匹配失败', data: null })
    }
  }

  /**
   * TMDB 跨作品组批量重匹配（2026-12-05 P3）：管理端多选资源，逐条 LLM 识别 + TMDB 搜索 + 事务写回。
   * 与 batch-ids 富化的区别：支持覆盖 manualMatch 锁定资源（forceRematch=true 显式解锁）。
   * 异步任务，进度 WS 复用 enrich topic（按 jobId 隔离），消息盒子 type=tmdb-rematch。
   */
  @routeConfig({
    method: 'post',
    path: '/admin/share/tmdb-rematch/batch',
    summary: '批量重匹配：多选资源逐条识别并重绑 TMDB（异步，jobId + WS 进度）',
    tags: ['资源分享-后台']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @body(z.object({
    ids: z.array(z.string().regex(/^[0-9a-f]{32}$/i)).min(1).max(REMATCH_BATCH_LIMIT),
    forceRematch: z.boolean().optional(),
    fieldMask: z.object({
      item: z.array(z.string()).optional(),
      edge: z.array(z.string()).optional(),
      share: z.array(z.string()).optional()
    }).optional()
  }))
  async adminTmdbRematchBatch(ctx: Context) {
    try {
      const { ids, forceRematch, fieldMask } = ctx.parsed?.body as any
      const force = forceRematch === true
      // 接口层归一化（纯函数下沉至 service 供单测）：未传 mask 默认只换主绑定 tmdbMeta；
      // force 必须带上 manualMatch 掩码，否则 rebindWithMask 双重门控不解锁
      const mask: RebindFieldMask = normalizeRematchFieldMask(fieldMask, force)
      const start = await shareRematchBatchService.startRematchJob(
        ids,
        force,
        mask,
        String((ctx as KoaContextWithUser).decode?.id || '') || undefined
      )
      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: start.jobId ? `已开始重匹配 ${start.total} 条` : '没有可重匹配的资源',
        data: start
      })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '批量重匹配失败', data: null })
    }
  }

  /**
   * 短剧封面截帧批量任务（2026-12-12）：自动筛选「夸克+not_found+单条目+无海报+有 mp4 fid」的资源，
   * 逐条拉视频头截帧 → 上传 R2 → 写回条目海报。异步，进度 WS 复用 enrich topic（按 jobId 隔离），
   * 消息盒子 type=short-drama-frame-cover。前置：R2 凭据 + ffmpeg 就绪，否则同步报错。
   */
  @routeConfig({
    method: 'post',
    path: '/admin/share/frame-cover/batch',
    summary: '短剧封面截帧：自动筛选未匹配短剧批量补封面（异步，jobId + WS 进度）',
    tags: ['资源分享-后台']
  })
  @middlewares([jwtMust, roleMust('admin')])
  async adminFrameCoverBatch(ctx: Context) {
    try {
      const start = await frameCoverBatchService.startFrameCoverJob(
        String((ctx as KoaContextWithUser).decode?.id || '') || undefined
      )
      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: start.jobId ? `已开始截帧 ${start.total} 条` : '没有待补封面的短剧',
        data: start
      })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '封面截帧任务启动失败', data: null })
    }
  }

  /** 重置截帧扫描游标（从 id 最小处重新扫全量；已生成封面的条目自动跳过） */
  @routeConfig({
    method: 'post',
    path: '/admin/share/frame-cover/reset-cursor',
    summary: '短剧封面截帧：重置扫描游标以便全量重新扫描（异步任务用）',
    tags: ['资源分享-后台']
  })
  @middlewares([jwtMust, roleMust('admin')])
  async adminFrameCoverResetCursor(ctx: Context) {
    try {
      await frameCoverBatchService.resetCursor()
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '扫描游标已重置', data: null })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '重置游标失败', data: null })
    }
  }

  /** 指定资源 ID 批量截帧（管理端定向触发/重试；单条失败不中断） */
  @routeConfig({
    method: 'post',
    path: '/admin/share/frame-cover/batch-ids',
    summary: '短剧封面截帧：指定资源 ID 批量补封面（异步，jobId + WS 进度）',
    tags: ['资源分享-后台']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @body(z.object({
    ids: z.array(z.string().regex(/^[0-9a-f]{32}$/i)).min(1).max(FRAME_COVER_BATCH_LIMIT)
  }))
  async adminFrameCoverBatchIds(ctx: Context) {
    try {
      const { ids } = ctx.parsed?.body as any
      const start = await frameCoverBatchService.startFrameCoverForIds(
        ids,
        String((ctx as KoaContextWithUser).decode?.id || '') || undefined
      )
      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: start.jobId ? `已开始截帧 ${start.total} 条` : '指定资源无可截帧项',
        data: start
      })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '封面截帧任务启动失败', data: null })
    }
  }

  /** 后台按 IDs 批量富化（管理端多选操作；异步任务，进度走 WS share:tmdb-enrich:{jobId}:*） */
  @routeConfig({
    method: 'post',
    path: '/admin/share/tmdb-enrich/batch-ids',
    summary: '按选中 IDs 批量 TMDB 匹配（异步任务，jobId + WS 进度；单次上限 500）',
    tags: ['资源分享-后台']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @body(z.object({
    ids: z.array(z.string()).min(1).max(500)
  }))
  async adminTmdbEnrichByIds(ctx: Context) {
    try {
      const { ids } = ctx.parsed?.body as any
      // 消息盒子（0925）：任务开始/结束回执投递给触发人
      const start = await tmdbMetaService.startEnrichJobByIds(
        ids,
        String((ctx as KoaContextWithUser).decode?.id || '') || undefined
      )
      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: start.jobId ? `已开始匹配 ${start.total} 条` : '没有可匹配的记录',
        data: start
      })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '批量匹配失败', data: null })
    }
  }


  /** 后台单条立即刮削（同步强制重查；source=tmdb 走原精细匹配，anilist/bangumi 走来源搜索取首条） */
  @routeConfig({
    method: 'post',
    path: '/admin/share/meta-enrich/:id',
    summary: '后台单条立即刮削（source=tmdb|anilist|bangumi，返回刮削后的 tmdbMeta）',
    tags: ['资源分享-后台']
  })
  @middlewares([jwtMust, roleMust('admin')])
  async adminMetaEnrichOne(ctx: Context) {
    try {
      const source = (ctx.query.source as string) || 'tmdb'
      const id = ctx.params.id
      const meta =
        source === 'tmdb'
          ? await tmdbMetaService.enrichShareNow(id)
          : await metaMatchService.autoEnrichBySource(
              id,
              source as 'anilist' | 'bangumi' | 'game' | 'googlebooks'
            )
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '刮削完成', data: meta })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '刮削失败', data: null })
    }
  }

  /** 后台批量富化（扫 tmdbMeta 为空的记录；notFound 过期重试不在范围，见交接文档 §4 已知限制） */
  @routeConfig({
    method: 'post',
    path: '/admin/share/tmdb-enrich',
    summary: '后台批量 TMDB 富化（默认 20 条，上限 100）',
    tags: ['资源分享-后台']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @body(z.object({
    limit: z.coerce.number().int().min(1).max(100).default(20)
  }))
  async adminTmdbEnrichBatch(ctx: Context) {
    try {
      const { limit } = (ctx.parsed?.body as any) ?? { limit: 20 }
      const report = await tmdbMetaService.batchEnrich(limit)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '批量富化完成', data: report })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '批量富化失败', data: null })
    }
  }

  // ========== 后台管理：手动匹配影视信息（2026-09-07；2026-09-09 泛化多来源 tmdb/bangumi） ==========

  /** 搜索影视条目（管理端手动匹配用，source 路由到对应 Provider） */
  @routeConfig({
    method: 'get',
    path: '/admin/share/meta-search',
    summary: '搜索影视条目（管理端手动匹配用；source=tmdb|anilist|bangumi 缺省 tmdb）',
    tags: ['资源分享-后台']
  })
  @middlewares([jwtMust, roleMust('admin')])
  async adminTmdbSearch(ctx: Context) {
    try {
      const query = String(ctx.query.query || '').trim()
      const type = (ctx.query.type as string) || 'movie'
      const page = Number(ctx.query.page) || 1
      const source = (ctx.query.source as string) || 'tmdb'

      if (!query) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.BAD_REQUEST, msg: '请提供搜索关键词', data: null })
        return
      }
      // 0922 T4.2：放行 multi（全平台并行搜索同款；gameProvider 忽略 type，tmdbProvider 接受 multi）
      if (type !== 'movie' && type !== 'tv' && type !== 'multi') {
        ctx.body = ctxBody({ success: false, code: ResponseCode.BAD_REQUEST, msg: '类型必须为 movie / tv / multi', data: null })
        return
      }
      if (!isMetaSource(source)) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.BAD_REQUEST, msg: `来源必须为 ${Object.keys(providers).join(' / ')}`, data: null })
        return
      }

      const result = await metaMatchService.search(query, type, page, source)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '搜索成功', data: result })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '搜索失败', data: null })
    }
  }

  /** 全平台并行搜索（管理端手动匹配 2026-09-12 改版：不指定来源/类型，一次搜全部平台，单来源失败不影响整体） */
  @routeConfig({
    method: 'get',
    path: '/admin/share/meta-search-all',
    summary: '全平台并行搜索影视条目（tmdb/anilist/bangumi 同时搜，按来源分组返回，含单来源失败状态）',
    tags: ['资源分享-后台']
  })
  @middlewares([jwtMust, roleMust('admin')])
  async adminTmdbSearchAll(ctx: Context) {
    try {
      const query = String(ctx.query.query || '').trim()
      const page = Number(ctx.query.page) || 1
      if (!query) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.BAD_REQUEST, msg: '请提供搜索关键词', data: null })
        return
      }
      const result = await metaMatchService.searchAll(query, page)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '搜索成功', data: result })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '搜索失败', data: null })
    }
  }

  /** 手动绑定影视条目（管理端指定 source + externalId + mediaType；2026-10-03 多选：items[0]=主匹配，其余=附加作品边） */
  @routeConfig({
    method: 'post',
    path: '/admin/share/meta-manual-bind',
    summary: '手动绑定影视条目（管理端多选绑定：items[0]=主匹配写资源身份，其余挂附加作品边；绑定后自动匹配跳过）',
    tags: ['资源分享-后台']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @body(z.object({
    shareId: z.string().nonempty(),
    items: z.array(z.object({
      source: z.enum(META_SOURCES).optional(),
      externalId: z.number().int().positive(),
      mediaType: z.enum(['movie', 'tv', 'game', 'book'])
    })).min(1).max(10),
    purgeForeignWorks: z.boolean().optional()
  }))
  async adminTmdbManualBind(ctx: Context) {
    try {
      const { shareId, items, purgeForeignWorks } = ctx.parsed?.body as any
      const meta = await metaMatchService.manualBind(shareId, items, { purgeForeignWorks })
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '手动绑定成功', data: meta })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '手动绑定失败', data: null })
    }
  }

  /** 设主绑定（管理端把已挂载条目断言为资源主身份；标题跟随该作品，不动归属边） */
  @routeConfig({
    method: 'post',
    path: '/admin/share/meta-set-primary',
    summary: '设主绑定：把资源已挂载的条目断言为资源主身份（写 tmdbMeta/manualMatch，标题跟随，不动归属边）',
    tags: ['资源分享-后台']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @body(z.object({
    shareId: z.string().nonempty(),
    itemId: z.string().nonempty()
  }))
  async adminSetPrimaryItem(ctx: Context) {
    try {
      const { shareId, itemId } = ctx.parsed?.body as any
      const meta = await metaMatchService.setPrimaryByItem(shareId, itemId)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '已设为主绑定', data: meta })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '设置主绑定失败', data: null })
    }
  }

  /** 自定义匹配信息（管理端手工填写元数据直接绑定，不经外部平台；source=custom，绑定后自动匹配跳过） */
  @routeConfig({
    method: 'post',
    path: '/admin/share/meta-custom-bind',
    summary: '自定义匹配媒体信息（管理端手工填写元数据直接绑定，source=custom，绑定后自动匹配跳过）',
    tags: ['资源分享-后台']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @body(z.object({
    shareId: z.string().nonempty(),
    title: z.string().nonempty(),
    mediaType: z.enum(['movie', 'tv', 'game', 'book', 'comic', 'software', 'course', 'music', 'other']),
    originalTitle: z.string().optional().nullable(),
    year: z.number().int().min(1900).max(2999).optional().nullable(),
    posterPath: z.string().optional().nullable(),
    overview: z.string().optional().nullable(),
    voteAverage: z.number().min(0).max(10).optional().nullable(),
    genres: z.array(z.string()).max(10).optional(),
    purgeForeignWorks: z.boolean().optional()
  }))
  async adminTmdbCustomBind(ctx: Context) {
    try {
      const { shareId, purgeForeignWorks, ...input } = ctx.parsed?.body as any
      const meta = await metaMatchService.customBind(shareId, input, { purgeForeignWorks })
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '自定义匹配成功', data: meta })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '自定义匹配失败', data: null })
    }
  }

  /** 解除绑定（管理端清除手动匹配） */
  @routeConfig({
    method: 'post',
    path: '/admin/share/meta-unbind',
    summary: '解除影视信息绑定（管理端清除手动匹配，恢复自动匹配能力）',
    tags: ['资源分享-后台']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @body(z.object({
    shareId: z.string().nonempty()
  }))
  async adminTmdbUnbind(ctx: Context) {
    try {
      const { shareId } = ctx.parsed?.body as any
      await tmdbMetaService.unbindTmdb(shareId)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '已解除绑定', data: null })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '解除绑定失败', data: null })
    }
  }

  // ========== 后台管理：TMDB 配置（cron_config 单一数据源，明文读写不脱敏） ==========

  /** 读取 TMDB 配置（明文） */
  @routeConfig({
    method: 'get',
    path: '/admin/share/tmdb-config',
    summary: '读取 TMDB 配置（明文不脱敏；accessToken 主凭据 / apiKey 备用 / fixedIp DNS 污染 workaround）',
    tags: ['资源分享-后台']
  })
  @middlewares([jwtMust, roleMust('admin')])
  async adminTmdbConfigGet(ctx: Context) {
    try {
      const config = await tmdbMetaService.peekConfig()
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取 TMDB 配置成功', data: config })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '获取 TMDB 配置失败', data: null })
    }
  }

  /** 写入 TMDB 配置（整体覆盖，写后清内存缓存即时生效） */
  @routeConfig({
    method: 'put',
    path: '/admin/share/tmdb-config',
    summary: '写入 TMDB 配置（整体覆盖）',
    tags: ['资源分享-后台']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @body(z.object({
    accessToken: z.string().nonempty(),
    apiKey: z.string().optional(),
    fixedIp: z.string().optional()
  }))
  async adminTmdbConfigUpdate(ctx: Context) {
    try {
      const config = (ctx.parsed?.body as any) ?? {}
      const saved = await tmdbMetaService.setConfig(config)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: 'TMDB 配置已保存', data: saved })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '保存 TMDB 配置失败', data: null })
    }
  }

  /** TMDB 连通性测试 */
  @routeConfig({
    method: 'post',
    path: '/admin/share/tmdb-config/test',
    summary: 'TMDB 连通性测试（用当前配置请求 /3/configuration）',
    tags: ['资源分享-后台']
  })
  @middlewares([jwtMust, roleMust('admin')])
  async adminTmdbConfigTest(ctx: Context) {
    try {
      const result = await tmdbMetaService.testConfig()
      ctx.body = ctxBody({
        success: result.success,
        code: result.success ? ResponseCode.OK : ResponseCode.BAD_REQUEST,
        msg: result.message,
        data: result
      })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '测试失败', data: null })
    }
  }

}

export { ShareMetaAdminController }
