/**
 * 播放记录 Controller（2026-10-15，全部登录态 jwtMust）
 *
 * POST   /api/play-history/report   心跳/终报 upsert（shareId+fid 粒度）
 * GET    /api/play-history/list     历史页分页（updatedAt 倒序）
 * GET    /api/play-history/progress 恢复进度查询（shareId+fid）
 * DELETE /api/play-history/:id      单条删除
 * DELETE /api/play-history          清空当前用户全部
 */
import { body, middlewares, responses, routeConfig, z } from 'koa-swagger-decorator'
import { Context } from 'koa'
import { ctxBody, ResponseCode } from '@/utils'
import { commonResponse, paginationData } from '@/controller/common'
import { jwtMust } from '@/middleware'
import { getErrorMessage } from '@/types/controller'
import type { KoaContextWithUser } from '@/types'
import { playHistoryService } from '@/service/PlayHistoryService'

const ReportReq = z.object({
  shareId: z.string().regex(/^[0-9a-fA-F]{32}$/, 'shareId 格式非法'),
  fid: z.string().min(1).max(64),
  videoTitle: z.string().max(255).optional(),
  fileName: z.string().max(255).optional(),
  posterPath: z.string().max(255).nullable().optional(),
  platform: z.string().max(32).optional(),
  duration: z.number().int().min(0).nullable().optional(),
  position: z.number().int().min(0)
})

/** 播放历史条目（继续观看置顶区块复用 list 字段口径，依然是冗余字段零 join） */
const HistoryRowSchema = z.object({
  id: z.string(),
  shareId: z.string(),
  fid: z.string(),
  videoTitle: z.string(),
  fileName: z.string(),
  posterPath: z.string().nullable(),
  platform: z.string(),
  duration: z.number().nullable(),
  position: z.number(),
  updatedAt: z.string()
})

class PlayHistoryController {
  @routeConfig({
    method: 'post',
    path: '/play-history/report',
    summary: '播放进度上报（心跳节流由前端负责；upsert 粒度 userId+shareId+fid）',
    tags: ['播放记录']
  })
  @middlewares([jwtMust])
  @body(ReportReq)
  @responses(commonResponse({ data: z.object({ id: z.string() }) }))
  async report(ctx: Context) {
    try {
      const userId = (ctx as KoaContextWithUser).decode!.id
      const data = await playHistoryService.report({ ...(ctx.parsed?.body as any), userId })
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '上报成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || '上报失败', data: null })
    }
  }

  @routeConfig({
    method: 'get',
    path: '/play-history/list',
    summary: '播放历史分页列表（updatedAt 倒序）',
    tags: ['播放记录']
  })
  @middlewares([jwtMust])
  @responses(commonResponse({ data: paginationData() }))
  async list(ctx: Context) {
    try {
      const userId = (ctx as KoaContextWithUser).decode!.id
      const q = ctx.query as any
      const data = await playHistoryService.list(userId, { current: q.current, size: q.size })
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取播放历史成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || '获取播放历史失败', data: null })
    }
  }

  @routeConfig({
    method: 'get',
    path: '/play-history/unfinished',
    summary: '全局未完成播放记录（继续观看置顶；updatedAt 倒序，与历史页分页解耦）',
    tags: ['播放记录']
  })
  @middlewares([jwtMust])
  @responses(commonResponse({ data: z.array(HistoryRowSchema) }))
  async unfinished(ctx: Context) {
    try {
      const userId = (ctx as KoaContextWithUser).decode!.id
      const data = await playHistoryService.unfinished(userId)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取未完成记录成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || '获取未完成记录失败', data: null })
    }
  }

  @routeConfig({
    method: 'get',
    path: '/play-history/progress',
    summary: '恢复进度查询（播放器打开时 seek 依据）',
    tags: ['播放记录']
  })
  @middlewares([jwtMust])
  @responses(commonResponse({ data: z.object({ position: z.number(), duration: z.number().nullable() }).nullable() }))
  async progress(ctx: Context) {
    try {
      const userId = (ctx as KoaContextWithUser).decode!.id
      const q = ctx.query as any
      const data = await playHistoryService.getProgress(userId, String(q.shareId || ''), String(q.fid || ''))
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取进度成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || '获取进度失败', data: null })
    }
  }

  @routeConfig({
    method: 'delete',
    path: '/play-history/:id',
    summary: '删除单条播放记录',
    tags: ['播放记录']
  })
  @middlewares([jwtMust])
  @responses(commonResponse({ data: z.boolean() }))
  async remove(ctx: Context) {
    try {
      const userId = (ctx as KoaContextWithUser).decode!.id
      await playHistoryService.remove(userId, String(ctx.params.id || ''))
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '已删除', data: true })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || '删除失败', data: null })
    }
  }

  @routeConfig({
    method: 'delete',
    path: '/play-history',
    summary: '清空当前用户全部播放记录',
    tags: ['播放记录']
  })
  @middlewares([jwtMust])
  @responses(commonResponse({ data: z.number() }))
  async clear(ctx: Context) {
    try {
      const userId = (ctx as KoaContextWithUser).decode!.id
      const affected = await playHistoryService.clear(userId)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: `已清空 ${affected} 条`, data: affected })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || '清空失败', data: null })
    }
  }
}

export { PlayHistoryController }
