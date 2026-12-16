/**
 * Share 审查 Controller - 无效/无树资源人工审查队列（2026-10-13 资源审查页）
 *
 * 只提供候选队列查询（summary/list）；复检复用 POST /share/link-check（精确 ids），
 * 删除复用 batch-delete → batch-hard-delete 两步。全部 jwtMust + roleMust('admin')。
 */

import { responses, routeConfig, z, middlewares } from 'koa-swagger-decorator'
import { Context } from 'koa'
import { ctxBody, ResponseCode } from '@/utils'
import { commonResponse } from '@/controller/common'
import { getErrorMessage, getErrorCode } from '@/types/controller'
import { jwtMust } from '@/middleware'
import { roleMust } from '@/middleware/permission'
import { normalizePositiveInt } from '@behind/common'
import { shareReviewService } from '@/service/Share/ShareReviewService'

const reviewRecord = z.object({
  id: z.string(),
  title: z.string(),
  platform: z.string(),
  status: z.number(),
  linkStatus: z.number(),
  linkCheckedAt: z.string().nullable(),
  linkCheckReason: z.string().nullable(),
  sourceType: z.string(),
  extractCode: z.string().nullable(),
  createdAt: z.string(),
  deletedAt: z.string().nullable()
})

class ShareReviewController {
  @routeConfig({
    method: 'get',
    path: '/admin/share/review/summary',
    summary: '资源审查各维度候选计数（invalid/invalidNoTree/noTree/recycled）',
    tags: ['资源分享-审查']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(commonResponse({
    data: z.object({
      invalid: z.number(),
      invalidNoTree: z.number(),
      noTree: z.number(),
      recycled: z.number()
    })
  }))
  async summary(ctx: Context) {
    try {
      const data = await shareReviewService.summary()
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取审查统计成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '获取审查统计失败', data: null })
    }
  }

  @routeConfig({
    method: 'get',
    path: '/admin/share/review/list',
    summary: '资源审查候选分页列表（dimension=invalid|invalidNoTree|noTree|recycled）',
    tags: ['资源分享-审查']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(commonResponse({
    data: z.object({
      records: z.array(reviewRecord),
      total: z.number(),
      current: z.number(),
      size: z.number()
    })
  }))
  async list(ctx: Context) {
    try {
      const query = ctx.query as Record<string, string>
      const data = await shareReviewService.list({
        dimension: query.dimension || 'invalid',
        current: normalizePositiveInt(query.current, 1),
        size: normalizePositiveInt(query.size, 20)
      })
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取审查列表成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '获取审查列表失败', data: null })
    }
  }
}

export { ShareReviewController }
