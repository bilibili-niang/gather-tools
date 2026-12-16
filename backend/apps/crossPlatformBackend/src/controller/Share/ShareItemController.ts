/**
 * ShareItem Controller - 内容条目管理后台（item 化模型的管理端 CRUD）
 *
 * 此前 share_item 零管理接口：管理员无法编辑/隐藏/合并/删除条目，也无法清理解绑残留。
 * 本控制器全部 jwtMust + roleMust('admin')，语义：
 * - 列表/详情：管理视角无公开口径限制（可见隐藏条目与隐藏边），versionCount 含隐藏边
 * - 编辑：重键逻辑在 ItemService.updateAdminItem（动键字段才重算 groupKey，冲突 409 引导走合并）
 * - 隐藏（status=1）：C 端读路径本就过滤 status=0，无需改读侧
 * - 合并/删边/删条目：硬删（paranoid:false 本就无软删），先删边再删行防孤儿
 * 惯例：控制器薄（解析参数 + try/catch ctxBody），逻辑在 ItemService；枚举白名单校验用
 * ItemService/admin-helpers 纯函数（单测覆盖见 .test/crossPlatformBackend/unit/service/share-item-admin.test.ts）
 */

import { responses, routeConfig, z, body, middlewares } from 'koa-swagger-decorator'
import { Context } from 'koa'
import { ctxBody, ResponseCode, BusinessError } from '@/utils'
import { commonResponse } from '@/controller/common'
import { shareItemService } from '@/service/Share/ItemService'
import { shareService } from '@/service/Share/ShareService'
import {
  isItemKind, isItemMatchStatus, isItemExternalSource,
  ITEM_KINDS, ITEM_EXTERNAL_SOURCES
} from '@/service/Share/ItemService/admin-helpers'
import { normalizePositiveInt } from '@behind/common'
import { getErrorMessage, getErrorCode } from '@/types/controller'
import { jwtMust } from '@/middleware'
import { roleMust } from '@/middleware/permission'
import { itemEnrichJob, ITEM_ENRICH_MAX } from '@/service/Share/ItemService/ItemEnrichJob'
import { itemLlmMatchJob, ITEM_LLM_MATCH_MAX } from '@/service/Share/ItemService/ItemLlmMatchJob'
import type { KoaContextWithUser } from '@/types'

/** 32 位十六进制条目/资源 id（CHAR(32) 主键，uuid 去连字符） */
const idParam = z.string().regex(/^[0-9a-fA-F]{32}$/, 'id 格式非法')

class ShareItemController {
  /**
   * 平台筛选选项（管理端，0925 用户需求：平台列表从接口获取）：全量口径
   * （不限状态/来源/树，管理列表能筛到下架与无树行）；C 端 /share/platforms
   * 是公开口径（上架+有树），管理端不可复用。前端拉取失败回落静态 PLATFORM_TAG_OPTIONS
   */
  @routeConfig({
    method: 'get',
    path: '/admin/share/platforms',
    summary: '平台筛选选项（管理端）：全量口径平台及资源数量',
    tags: ['资源分享-条目管理']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(commonResponse({ data: z.array(z.object({ platform: z.string(), count: z.number() })) }))
  async platforms(ctx: Context) {
    try {
      const data = await shareService.listPlatformsAdmin()
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取平台列表成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '获取平台列表失败', data: null })
    }
  }

  /** 条目管理列表：管理端全表（含隐藏），keyword/kind/matchStatus/status/externalSource 过滤 */
  @routeConfig({
    method: 'get',
    path: '/admin/share/items',
    summary: '条目管理列表（分页，含隐藏条目；versionCount 含隐藏边）',
    tags: ['资源分享-条目管理']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(commonResponse({
    data: z.object({
      records: z.array(z.any()),
      total: z.number(),
      current: z.number(),
      size: z.number()
    })
  }))
  async list(ctx: Context) {
    try {
      // query 沿用 ShareController 管理端惯例：ctx.query 原始读取 + 手工白名单校验（Swagger 文档面不掺 query）
      const q = ctx.query as any
      // 枚举白名单校验：query 是原始字符串，白名单函数不过直接 400（Swagger schema 只是文档面）
      if (q.kind && !isItemKind(q.kind)) throw new BusinessError(`kind 非法：${q.kind}`)
      if (q.matchStatus && !isItemMatchStatus(q.matchStatus)) throw new BusinessError(`matchStatus 非法：${q.matchStatus}`)
      if (q.externalSource && !isItemExternalSource(q.externalSource)) throw new BusinessError(`externalSource 非法：${q.externalSource}`)
      let status: number | undefined
      if (q.status !== undefined && q.status !== '') {
        const n = Number(q.status)
        if (n !== 0 && n !== 1) throw new BusinessError('status 仅支持 0/1')
        status = n
      }
      const data = await shareItemService.listAdminItems({
        keyword: q.keyword ? String(q.keyword) : undefined,
        kind: q.kind,
        matchStatus: q.matchStatus,
        status,
        externalSource: q.externalSource,
        current: normalizePositiveInt(q.current, 1),
        size: normalizePositiveInt(q.size, 20, 100)
      })
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取条目列表成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '获取条目列表失败', data: null })
    }
  }

  /**
   * 影片版本列表（管理端口径，0925）：C 端 /share/items/versions/:key 的管理面镜像——
   * 同键解析同条目/边筛选，只放宽资源行口径（下架/无树成员可见），版本行带 status。
   * work 页管理员登录时以此拉版本网格，下架资源在组内可见可管理
   */
  @routeConfig({
    method: 'get',
    path: '/admin/share/items/versions/:key',
    summary: '影片版本列表（管理端口径，含下架/无树资源；:key 兼容条目 id/影片键/完整组键）',
    tags: ['资源分享-条目管理']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(commonResponse({ data: z.any() }))
  async workVersions(ctx: Context) {
    try {
      const { key } = ctx.params as { key: string }
      if (!key) throw new BusinessError('key 不能为空')
      const data = await shareService.adminItemVersions(key)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取影片版本列表成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '获取影片版本列表失败', data: null })
    }
  }

  /**
   * 可恢复 notFound 预览（2026-12-07 未识别治理）：只列"标题带可剥离噪声"的 notFound，
   * 这些是弱清洗坑害的存量条目，强清洗重刮可救。只读，供管理员确认后用
   * POST /admin/share/items/enrich 按 ID 批量触发（禁止全量 24k 重搜打爆搜索源）。
   *
   * 注意：必须注册在 GET /admin/share/items/:id 之前，否则会被 :id 详情路由抢占并返回"条目不存在"。
   */
  @routeConfig({
    method: 'get',
    path: '/admin/share/items/recoverable-notfound',
    summary: '可恢复 notFound 预览（标题带噪声的存量条目；blindspot=true 追加无噪声影视盲区）',
    tags: ['资源分享-条目管理']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(commonResponse({
    data: z.array(z.object({
      id: z.string(),
      title: z.string(),
      cleanedTitle: z.string().describe('强清洗后的查询词（重刮将用它）')
    }))
  }))
  async recoverableNotFound(ctx: Context) {
    try {
      const query = ctx.parsed?.query as { limit?: string; kind?: string; offset?: string; blindspot?: string } | undefined
      const limit = normalizePositiveInt(query?.limit, 100)
      const offset = normalizePositiveInt(query?.offset, 0, 100000)
      const kind = query?.kind === 'movie' || query?.kind === 'tv' ? query.kind : undefined
      const includeBlindspot = query?.blindspot === 'true'
      const rows = await itemEnrichJob.listRecoverableNotFound(Math.min(ITEM_ENRICH_MAX, limit), kind, offset, includeBlindspot)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取可恢复条目成功', data: rows })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '获取可恢复条目失败', data: null })
    }
  }

  /** 条目详情：全字段 + edges（含隐藏边）逐条 join share 概要 */
  @routeConfig({
    method: 'get',
    path: '/admin/share/items/:id',
    summary: '条目详情（含隐藏条目；edges 关联资源概要）',
    tags: ['资源分享-条目管理']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(commonResponse({ data: z.any() }))
  async detail(ctx: Context) {
    try {
      const { id } = ctx.params
      const data = await shareItemService.getAdminItemDetail(id)
      if (!data) throw new BusinessError('条目不存在', 404)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取条目详情成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '获取条目详情失败', data: null })
    }
  }

  /** 编辑条目：动到键相关字段会重算 groupKey，冲突（他行已占键）409 */
  @routeConfig({
    method: 'put',
    path: '/admin/share/items/:id',
    summary: '编辑条目（标题/类型/季号/外部 ID/年份/海报/简介/ genres；重键冲突返回 409）',
    tags: ['资源分享-条目管理']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @body(z.object({
    title: z.string().min(1).max(200).optional(),
    kind: z.enum(ITEM_KINDS).optional(),
    seasonNumber: z.coerce.number().int().min(0).max(9999).optional(),
    externalSource: z.enum(ITEM_EXTERNAL_SOURCES).optional(),
    externalId: z.string().max(64).optional(),
    year: z.coerce.number().int().min(1800).max(2100).nullable().optional(),
    posterPath: z.string().max(500).nullable().optional(),
    overview: z.string().max(5000).nullable().optional(),
    genres: z.array(z.string().min(1).max(50)).max(10).nullable().optional()
  }))
  async update(ctx: Context) {
    try {
      const { id } = ctx.params
      const patch = ctx.parsed?.body as Record<string, unknown>
      const data = await shareItemService.updateAdminItem(id, patch)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '更新条目成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '更新条目失败', data: null })
    }
  }

  /** 隐藏/恢复条目：隐藏=1 后从所有 C 端读路径消失（读路径已过滤 status=0） */
  @routeConfig({
    method: 'post',
    path: '/admin/share/items/:id/status',
    summary: '设置条目状态（0=正常 1=隐藏）',
    tags: ['资源分享-条目管理']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @body(z.object({
    status: z.coerce.number().refine((v) => v === 0 || v === 1, 'status 仅 0/1')
  }))
  async setStatus(ctx: Context) {
    try {
      const { id } = ctx.params
      const { status } = ctx.parsed?.body as { status: number }
      const data = await shareItemService.setItemStatus(id, status)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: status === 1 ? '条目已隐藏' : '条目已恢复', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '设置条目状态失败', data: null })
    }
  }

  /** 合并条目：source 边全部过继 target 后硬删 source（重复条目去重用） */
  @routeConfig({
    method: 'post',
    path: '/admin/share/items/:id/merge-into/:targetId',
    summary: '合并条目（source 边过继 target，删除 source；返回 movedEdges）',
    tags: ['资源分享-条目管理']
  })
  @middlewares([jwtMust, roleMust('admin')])
  async mergeInto(ctx: Context) {
    try {
      const { id, targetId } = ctx.params as { id: string; targetId: string }
      if (!idParam.safeParse(targetId).success) throw new BusinessError('targetId 格式非法')
      const data = await shareItemService.mergeItem(id, targetId)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '合并条目成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '合并条目失败', data: null })
    }
  }

  /** 删除条目（垃圾条目硬删）：先删全部边再删行 */
  @routeConfig({
    method: 'delete',
    path: '/admin/share/items/:id',
    summary: '删除条目（硬删，连带全部关联边）',
    tags: ['资源分享-条目管理']
  })
  @middlewares([jwtMust, roleMust('admin')])
  async remove(ctx: Context) {
    try {
      const { id } = ctx.params
      const data = await shareItemService.deleteItem(id)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '删除条目成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '删除条目失败', data: null })
    }
  }

  /** 解绑单条边：删边；条目剩余边数=0 时连条目一起删（防孤儿），返回 itemRemoved 供前端刷新列表 */
  @routeConfig({
    method: 'delete',
    path: '/admin/share/items/:id/edges/:shareId',
    summary: '解绑条目与资源的单条边（条目因此无边时连条目一起删）',
    tags: ['资源分享-条目管理']
  })
  @middlewares([jwtMust, roleMust('admin')])
  async removeEdge(ctx: Context) {
    try {
      const { id, shareId } = ctx.params as { id: string; shareId: string }
      if (!idParam.safeParse(shareId).success) throw new BusinessError('shareId 格式非法')
      const data = await shareItemService.removeEdge(id, shareId)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '解绑成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '解绑失败', data: null })
    }
  }

  /**
   * 批量 TMDB 刮削（多选触发，异步任务）：逐条 enrichByTitle 回填海报/评分/年份，
   * 状态只升不降（verified 跳过）；进度经 WS share:item-enrich:{jobId}:* 推送。
   * 需求：.docs/09-29/条目批量TMDB刮削需求.md
   */
  @routeConfig({
    method: 'post',
    path: '/admin/share/items/enrich',
    summary: '条目批量 TMDB 刮削（异步任务，进度经 WS 推送）',
    tags: ['资源分享-条目管理']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @body(z.object({
    ids: z.array(idParam).min(1).max(ITEM_ENRICH_MAX).describe('条目 ID 列表（多选，上限 500）')
  }))
  @responses(commonResponse({
    data: z.object({
      jobId: z.string().describe('刮削任务 ID（空字符串 = 条目不存在）'),
      total: z.number().int().describe('本次刮削条数'),
      reused: z.boolean().describe('是否复用了正在运行的任务')
    })
  }))
  async enrich(ctx: Context) {
    try {
      const { ids } = ctx.parsed?.body as { ids: string[] }
      const uniqueIds = [...new Set(ids)]
      const start = await itemEnrichJob.startEnrich(uniqueIds)
      const msg = start.reused
        ? '已有刮削任务进行中，已复用该任务'
        : start.jobId
          ? `已开始刮削 ${start.total} 个条目`
          : '条目不存在'
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg, data: start })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '条目刮削失败', data: null })
    }
  }

  /**
   * 条目维度 LLM 识别并匹配（2026-12-10，条目管理页顶部按钮）：
   * 逐条 LLM 还原片名 → TMDB 搜索 → 纠正标题/类型/外部ID/元数据，撞键则合并去重。
   * 与 enrich（纯正则、只补元数据不改标题）严格区分；进度 WS 复用 item-enrich topic，按 jobId 隔离。
   * 注册在 /:id 详情路由之前，避免被 :id 抢占。
   */
  @routeConfig({
    method: 'post',
    path: '/admin/share/items/llm-match',
    summary: '条目 LLM 识别并匹配（异步任务，纠正标题并完成 TMDB 匹配，撞键合并）',
    tags: ['资源分享-条目管理']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @body(z.object({
    ids: z.array(idParam).min(1).max(ITEM_LLM_MATCH_MAX).describe('条目 ID 列表（多选，上限 50）')
  }))
  @responses(commonResponse({
    data: z.object({
      jobId: z.string().describe('任务 ID（空字符串 = 条目不存在）'),
      total: z.number().int().describe('本次处理条数'),
      reused: z.boolean().describe('是否复用了正在运行的任务')
    })
  }))
  async llmMatch(ctx: Context) {
    try {
      const { ids } = ctx.parsed?.body as { ids: string[] }
      const start = await itemLlmMatchJob.startMatch(
        [...new Set(ids)],
        { userId: String((ctx as KoaContextWithUser).decode?.id || ''), type: 'item-llm-match', label: 'LLM 识别并匹配' }
      )
      const msg = start.reused
        ? '已有识别任务进行中，已复用该任务'
        : start.jobId
          ? `已开始识别 ${start.total} 个条目`
          : '条目不存在'
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg, data: start })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || 'LLM 识别并匹配失败', data: null })
    }
  }
}

export { ShareItemController }
