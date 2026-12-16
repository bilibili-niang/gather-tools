/**
 * Share Admin Controller - 后台 CRUD/批量 9 端点（adminList/Detail/Remove/Restore/BatchSetStatus/BatchRemove/BatchRestore/HardDelete/BatchHardDelete）
 *
 * 自 ShareController 拆出（纯移动：方法体/装饰器/注释/中间件挂载逐字保留）
 * Tags: ['资源分享-后台']，jwtMust + roleMust('admin') 挂载原样
 */

import { body, middlewares, routeConfig, z } from 'koa-swagger-decorator'
import { Context } from 'koa'
import { ctxBody, ResponseCode } from '@/utils'
import { shareService } from '@/service/Share/ShareService'
import { tmdbMetaService } from '@/service/Share/TmdbMetaService'
import { jwtMust } from '@/middleware'
import { roleMust } from '@/middleware/permission'
import { getErrorCode, getErrorMessage } from '@/types/controller'
import { normalizePositiveInt } from '@behind/common'
import { SHARE_STATUS } from '@/config/shareEnums'
import { detailOnlyLogger } from '@/config/log4j'

class ShareAdminController {
  /** 发布分享（自动识别平台） */
  // ========== 后台管理接口（share:manage） ==========

  @routeConfig({
    method: 'get',
    path: '/admin/share/list',
    summary: '后台分享管理列表（含已下架与软删行，软删行带 deletedAt 可还原）',
    tags: ['资源分享-后台']
  })
  @middlewares([jwtMust, roleMust('admin')])
  async adminList(ctx: Context) {
    try {
      const q = ctx.query as any
      detailOnlyLogger.trace(`[ShareController.adminList] 请求参数: ${JSON.stringify(q)}`)
      const result = await shareService.list({
        current: normalizePositiveInt(q.current, 1),
        // 管理端放开到 1000（配合列表页 pageSizeOptions；C 端 /share/list 维持 100 防拖库）
        size: normalizePositiveInt(q.size, 20, 1000),
        keyword: q.keyword,
        platform: q.platform,
        status: q.status !== undefined ? Number(q.status) : undefined,
        linkStatus: q.linkStatus !== undefined ? Number(q.linkStatus) : undefined,
        sourceType: q.sourceType && q.sourceType !== 'all' ? q.sourceType : undefined,
        tagIds: q.tagIds ? String(q.tagIds).split(',').filter(Boolean) : undefined,
        // 0922 T6.3：AI 识别状态筛选（白名单在 service 层）
        aiReviewStatus: q.aiReviewStatus || undefined,
        // 2026-10-10：刮削匹配状态筛选（unmatched/matched/not_found，白名单在 service 层）
        metaMatchStatus: q.metaMatchStatus || undefined,
        country: q.country,
        // 表头方向排序 / 提取码派生态过滤（白名单在 service 层，未知键静默回退默认排序）
        ascs: q.ascs || undefined,
        descs: q.descs || undefined,
        codeStatus: q.codeStatus || undefined,
        // 0929 进阶：删除状态筛选（query 里是 'true'/'false' 字符串，翻成 boolean；语义在 buildShareListWhere）
        deleted: q.deleted === 'true' ? true : q.deleted === 'false' ? false : undefined,
        // 是否有文件树筛选（'true'/'false' 翻 boolean；生成列 where 在 buildShareListWhere）
        hasTree: q.hasTree === 'true' ? true : q.hasTree === 'false' ? false : undefined,
        // 0929 用户拍板：管理列表可见软删行（状态列「已删除」徽章 + 还原操作）
        withDeleted: true
      })
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取后台分享列表成功', data: result })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: '获取后台分享列表失败', data: getErrorMessage(e) })
    }
  }

  /** 后台详情（不增加浏览量） */
  @routeConfig({
    method: 'get',
    path: '/admin/share/detail/:id',
    summary: '后台分享详情（不增加浏览量）',
    tags: ['资源分享-后台']
  })
  @middlewares([jwtMust, roleMust('admin')])
  async adminDetail(ctx: Context) {
    try {
      const data = await shareService.adminDetail(ctx.params.id)
      // TMDB 惰性富化：后台详情同样触发（fire-and-forget）
      void tmdbMetaService.enrichShareLazy(data as any).catch(err => {
        detailOnlyLogger.error(`[ShareController.adminDetail] TMDB 惰性富化异常: ${err?.message || err}`)
      })
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取后台详情成功', data })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '获取后台详情失败', data: null })
    }
  }

  @routeConfig({
    method: 'delete',
    path: '/admin/share/remove/:id',
    summary: '后台删除（paranoid 软删写 deletedAt）',
    tags: ['资源分享-后台']
  })
  @middlewares([jwtMust, roleMust('admin')])
  async adminRemove(ctx: Context) {
    try {
      const id = ctx.params.id
      const res = await shareService.adminRemove(id)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '删除成功', data: res })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '删除失败', data: null })
    }
  }

  @routeConfig({
    method: 'post',
    path: '/admin/share/restore/:id',
    summary: '后台恢复分享（软删行清 deletedAt 复位上架）',
    tags: ['资源分享-后台']
  })
  @middlewares([jwtMust, roleMust('admin')])
  async adminRestore(ctx: Context) {
    try {
      const id = ctx.params.id
      const res = await shareService.adminRestore(id)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '恢复成功', data: res })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '恢复失败', data: null })
    }
  }

  /** 后台批量上架/下架（管理端多选操作；破坏性的删除仅开放单条，不在批量范围） */
  @routeConfig({
    method: 'post',
    path: '/admin/share/batch-status',
    summary: '后台批量上架/下架（单次上限 500；仅支持 上架(0)/下架(1)）',
    tags: ['资源分享-后台']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @body(z.object({
    ids: z.array(z.string()).min(1).max(500),
    status: z
      .number()
      .int()
      .refine(v => v === SHARE_STATUS.ONLINE || v === SHARE_STATUS.OFFLINE, '批量操作仅支持上架/下架')
  }))
  async adminBatchSetStatus(ctx: Context) {
    try {
      const { ids, status } = ctx.parsed?.body as any
      const res = await shareService.adminBatchSetStatus(ids, status)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: `已更新 ${res.affected} 条`, data: res })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '批量操作失败', data: null })
    }
  }

  /** 后台批量软删（0925 P1-4：批量清理空壳/引流资源；软删可经 restore 单条恢复） */
  @routeConfig({
    method: 'post',
    path: '/admin/share/batch-delete',
    summary: '后台批量删除（软删 paranoid，单次上限 100；已删/不存在跳过）',
    tags: ['资源分享-后台']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @body(z.object({
    ids: z.array(z.string()).min(1).max(500)
  }))
  async adminBatchRemove(ctx: Context) {
    try {
      const { ids } = ctx.parsed?.body as { ids: string[] }
      const data = await shareService.adminBatchRemove(ids)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: `批量删除完成：删除 ${data.deleted} 条，跳过 ${data.skipped} 条`, data })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '批量删除失败', data: null })
    }
  }

  /** 后台批量恢复软删行（回收站找回；与批量软删/批量硬删除成对，活行自动跳过） */
  @routeConfig({
    method: 'post',
    path: '/admin/share/batch-restore',
    summary: '后台批量恢复软删行（复位上架；单次上限 500，仅已软删行生效）',
    tags: ['资源分享-后台']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @body(z.object({
    ids: z.array(z.string()).min(1).max(500)
  }))
  async adminBatchRestore(ctx: Context) {
    try {
      const { ids } = ctx.parsed?.body as { ids: string[] }
      const data = await shareService.adminBatchRestore(ids)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: `批量恢复完成：恢复 ${data.restored} 条，跳过 ${data.skipped} 条`, data })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '批量恢复失败', data: null })
    }
  }

  /** 后台硬删除（2026-09-30：回收站彻底清除；仅限已软删行，连带清理条目/标签/影片边） */
  @routeConfig({
    method: 'delete',
    path: '/admin/share/hard-delete/:id',
    summary: '后台硬删除（物理删除不可恢复；单条显式操作任意状态可删，连带清理关联边）',
    tags: ['资源分享-后台']
  })
  @middlewares([jwtMust, roleMust('admin')])
  async adminHardDelete(ctx: Context) {
    try {
      const id = ctx.params.id
      const res = await shareService.adminHardDelete(id)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '已彻底删除', data: res })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '彻底删除失败', data: null })
    }
  }

  /** 后台批量硬删除（多选；仅已软删行生效，未删/不存在自动跳过） */
  @routeConfig({
    method: 'post',
    path: '/admin/share/batch-hard-delete',
    summary: '后台批量硬删除（物理删除不可恢复；单次上限 500，仅已软删行生效）',
    tags: ['资源分享-后台']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @body(z.object({
    ids: z.array(z.string()).min(1).max(500)
  }))
  async adminBatchHardDelete(ctx: Context) {
    try {
      const { ids } = ctx.parsed?.body as { ids: string[] }
      const data = await shareService.adminBatchHardDelete(ids)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: `彻底删除完成：删除 ${data.deleted} 条，跳过 ${data.skipped} 条`, data })
    } catch (e) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '批量彻底删除失败', data: null })
    }
  }

}

export { ShareAdminController }
