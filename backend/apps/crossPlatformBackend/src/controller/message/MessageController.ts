/**
 * Message Controller - 用户消息盒子（0925）
 *
 * 全部路由 jwtMust（登录即可，不限 admin）：消息按接收人 userId 隔离，
 * 数据范围在 Service/Repository 层锁死本人。挂载于 /api 前缀（router/api-index.ts）。
 */

import { body, middlewares, responses, routeConfig, z } from 'koa-swagger-decorator'
import { Context } from 'koa'
import { ctxBody, ResponseCode } from '@/utils'
import { commonResponse } from '@/controller/common'
import { jwtMust } from '@/middleware'
import { getErrorMessage } from '@/types/controller'
import type { KoaContextWithUser } from '@/types'
import { messageService } from '@/service/Message/MessageService'

class MessageController {
  /** 消息列表（本人，createdAt 倒序；status=unread 只看未读） */
  @routeConfig({
    method: 'get',
    path: '/message/list',
    summary: '我的消息列表（分页，status=unread 只看未读）',
    tags: ['消息盒子']
  })
  @middlewares([jwtMust])
  @responses(commonResponse({
    data: z.object({
      records: z.array(z.any()),
      total: z.number(),
      current: z.number(),
      size: z.number(),
      pages: z.number()
    })
  }))
  async list(ctx: Context) {
    try {
      const userId = String((ctx as KoaContextWithUser).decode?.id || '')
      if (!userId) throw new Error('未识别到登录用户')
      const data = await messageService.list(userId, {
        current: ctx.query.current,
        size: ctx.query.size,
        status: ctx.query.status
      })
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取消息列表成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || '获取消息列表失败', data: null })
    }
  }

  /** 未读数（铃铛角标） */
  @routeConfig({
    method: 'get',
    path: '/message/unread-count',
    summary: '我的未读消息数',
    tags: ['消息盒子']
  })
  @middlewares([jwtMust])
  @responses(commonResponse({ data: z.object({ count: z.number() }) }))
  async unreadCount(ctx: Context) {
    try {
      const userId = String((ctx as KoaContextWithUser).decode?.id || '')
      if (!userId) throw new Error('未识别到登录用户')
      const count = await messageService.unreadCount(userId)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取未读数成功', data: { count } })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || '获取未读数失败', data: null })
    }
  }

  /** 标记已读（指定 id 集合） */
  @routeConfig({
    method: 'post',
    path: '/message/read',
    summary: '标记消息已读（本人消息，传 id 数组）',
    tags: ['消息盒子']
  })
  @middlewares([jwtMust])
  @body(z.object({ ids: z.array(z.string().min(1)).min(1).describe('消息 id 集合') }))
  @responses(commonResponse({ data: z.object({ updated: z.number() }) }))
  async read(ctx: Context) {
    try {
      const userId = String((ctx as KoaContextWithUser).decode?.id || '')
      const { ids } = ctx.parsed?.body as { ids: string[] }
      if (!userId) throw new Error('未识别到登录用户')
      const updated = await messageService.markRead(userId, ids)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '已标记已读', data: { updated } })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || '标记已读失败', data: null })
    }
  }

  /** 全部已读 */
  @routeConfig({
    method: 'post',
    path: '/message/read-all',
    summary: '全部标记已读（本人全部未读）',
    tags: ['消息盒子']
  })
  @middlewares([jwtMust])
  @responses(commonResponse({ data: z.object({ updated: z.number() }) }))
  async readAll(ctx: Context) {
    try {
      const userId = String((ctx as KoaContextWithUser).decode?.id || '')
      if (!userId) throw new Error('未识别到登录用户')
      const updated = await messageService.markAllRead(userId)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '已全部标记已读', data: { updated } })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || '全部已读失败', data: null })
    }
  }

  /** 任务执行日志回查（0930 消息点击展开明细）：按 jobId 扫 app_log 任务窗口 */
  @routeConfig({
    method: 'get',
    path: '/message/task-log/:jobId',
    summary: '任务执行日志回查（消息点击展开明细，校验消息归属本人）',
    tags: ['消息盒子']
  })
  @middlewares([jwtMust])
  @responses(commonResponse({
    data: z.object({
      lines: z.array(z.object({
        id: z.string(),
        level: z.string(),
        message: z.string(),
        createdAt: z.date().or(z.string())
      })),
      titles: z.record(z.object({ title: z.string(), platform: z.string() })).describe('逐条行裸 id → 资源标题/平台（查不到的 id 不在表内）')
    })
  }))
  async taskLog(ctx: Context) {
    try {
      const userId = String((ctx as KoaContextWithUser).decode?.id || '')
      if (!userId) throw new Error('未识别到登录用户')
      const jobId = String(ctx.params.jobId || '').trim()
      if (!jobId) throw new Error('缺少 jobId')
      const data = await messageService.taskLog(userId, jobId)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取任务日志成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || '获取任务日志失败', data: null })
    }
  }

  /** 清空已读（硬删本人已读行；未读不受影响） */
  @routeConfig({
    method: 'post',
    path: '/message/clear-read',
    summary: '清空已读消息（硬删本人已读行）',
    tags: ['消息盒子']
  })
  @middlewares([jwtMust])
  @responses(commonResponse({ data: z.object({ removed: z.number() }) }))
  async clearRead(ctx: Context) {
    try {
      const userId = String((ctx as KoaContextWithUser).decode?.id || '')
      if (!userId) throw new Error('未识别到登录用户')
      const removed = await messageService.clearRead(userId)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '已清空已读消息', data: { removed } })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || '清空已读失败', data: null })
    }
  }
}

export { MessageController }
