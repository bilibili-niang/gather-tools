/**
 * ShareReport Controller — 网盘资源侵权投诉
 *
 * POST /share/report        — C 端提交投诉（免登录；限流 + 24h 重复窗口）
 * GET  /share/report/list   — 管理端投诉列表（jwtMust + 权限）
 * POST /share/report/handle — 管理端处理（已处理/已忽略）
 * GET  /share/report/summary— 管理端计数总览（待处理角标）
 */

import { body, middlewares, responses, routeConfig, z } from 'koa-swagger-decorator'
import { Context } from 'koa'
import { ctxBody, ResponseCode } from '@/utils'
import { commonResponse } from '@/controller/common'
import { jwtMust } from '@/middleware'
import { roleMust } from '@/middleware/permission'
import { getErrorMessage } from '@/types/controller'
import { shareReportService } from '@/service/Share/ShareReportService'
import { registerRateLimit } from '@/middleware/rateLimit'

/** C 端提交投诉 Body（免登录：contact 选填，规避 PII 强收集） */
export const SubmitReportReq = z.object({
  reportShareId: z.string().length(32).describe('被投诉资源 ID（share.id）'),
  reportType: z.enum(['infringement']).default('infringement').describe('投诉类型：infringement=侵权'),
  reason: z.string().min(10).max(500).describe('投诉说明（10~500 字）'),
  contact: z.string().max(100).optional().nullable().describe('联系方式（选填，手机号/邮箱/微信号）')
})

/** 管理端列表 Query */
export const ReportListQuery = z.object({
  current: z.coerce.number().int().min(1).optional().describe('页码，默认 1'),
  size: z.coerce.number().int().min(1).max(100).optional().describe('每页条数，默认 20，上限 100'),
  status: z.coerce.number().int().optional().describe('处理状态筛选：0=待处理 / 1=已处理 / 2=已忽略；不传=全部'),
  keyword: z.string().max(100).optional().describe('关键词（匹配投诉说明/联系方式）')
})

/** 管理端处理 Body */
export const HandleReportReq = z.object({
  id: z.string().length(32).describe('投诉记录 ID'),
  status: z.coerce.number().int().describe('目标状态：1=已处理 / 2=已忽略'),
  handleNote: z.string().max(255).optional().describe('处理备注')
})

class ShareReportController {
  @routeConfig({
    method: 'post',
    path: '/share/report',
    summary: '提交网盘资源侵权投诉（免登录）',
    tags: ['资源分享']
  })
  @middlewares([registerRateLimit({ windowMs: 60 * 1000, max: 3, message: '投诉提交过于频繁，请 1 分钟后再试' })])
  @body(SubmitReportReq)
  @responses(commonResponse({
    data: z.object({ id: z.string().describe('投诉记录 ID') })
  }))
  async submit(ctx: Context) {
    try {
      const data = ctx.parsed?.body as any
      const result = await shareReportService.submit({
        reportShareId: data.reportShareId,
        reportType: data.reportType,
        reason: data.reason,
        contact: data.contact ?? null
      })
      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: '投诉已提交，我们会尽快核实处理',
        data: result
      })
    } catch (e: unknown) {
      ctx.body = ctxBody({
        success: false,
        code: (e as any)?.code || ResponseCode.INTERNAL_ERROR,
        msg: getErrorMessage(e) || '提交投诉失败',
        data: null
      })
    }
  }

  @routeConfig({
    method: 'get',
    path: '/share/report/list',
    summary: '投诉列表（管理端）',
    tags: ['资源分享']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(commonResponse({
    data: z.object({
      records: z.array(z.any()),
      total: z.number().int(),
      current: z.number().int(),
      size: z.number().int()
    })
  }))
  async list(ctx: Context) {
    try {
      const q = ctx.query as any
      const result = await shareReportService.list({
        current: q?.current ?? 1,
        size: q?.size ?? 20,
        status: q?.status,
        keyword: q?.keyword
      })
      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: '获取投诉列表成功',
        data: result
      })
    } catch (e: unknown) {
      ctx.body = ctxBody({
        success: false,
        code: (e as any)?.code || ResponseCode.INTERNAL_ERROR,
        msg: getErrorMessage(e) || '获取投诉列表失败',
        data: null
      })
    }
  }

  @routeConfig({
    method: 'post',
    path: '/share/report/handle',
    summary: '处理投诉（标记已处理/已忽略，管理端）',
    tags: ['资源分享']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @body(HandleReportReq)
  @responses(commonResponse({
    data: z.object({ affected: z.number().int() })
  }))
  async handle(ctx: Context) {
    try {
      const data = ctx.parsed?.body as any
      const affected = await shareReportService.handle({
        id: data.id,
        status: data.status,
        handleNote: data.handleNote
      })
      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: '处理成功',
        data: { affected }
      })
    } catch (e: unknown) {
      ctx.body = ctxBody({
        success: false,
        code: (e as any)?.code || ResponseCode.INTERNAL_ERROR,
        msg: getErrorMessage(e) || '处理投诉失败',
        data: null
      })
    }
  }

  @routeConfig({
    method: 'post',
    path: '/share/report/batch-handle',
    summary: '批量处理投诉（标记已处理/已忽略，管理端；同态/不存在自动跳过）',
    tags: ['资源分享']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @body(z.object({
    ids: z.array(z.string()).min(1).max(500).describe('投诉记录 ID 列表'),
    status: z.coerce.number().int().describe('目标状态：1=已处理 / 2=已忽略'),
    handleNote: z.string().max(255).optional().describe('处理备注（批量统一附注，可空）')
  }))
  @responses(commonResponse({
    data: z.object({
      handled: z.number().int(),
      skipped: z.number().int()
    })
  }))
  async batchHandle(ctx: Context) {
    try {
      const data = ctx.parsed?.body as any
      const result = await shareReportService.handleBatch({
        ids: data.ids,
        status: data.status,
        handleNote: data.handleNote
      })
      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: `批量处理完成：处理 ${result.handled} 条，跳过 ${result.skipped} 条`,
        data: result
      })
    } catch (e: unknown) {
      ctx.body = ctxBody({
        success: false,
        code: (e as any)?.code || ResponseCode.INTERNAL_ERROR,
        msg: getErrorMessage(e) || '批量处理投诉失败',
        data: null
      })
    }
  }

  @routeConfig({
    method: 'get',
    path: '/share/report/summary',
    summary: '投诉计数总览（管理端，待处理角标）',
    tags: ['资源分享']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(commonResponse({
    data: z.object({
      pending: z.number().int(),
      handled: z.number().int(),
      ignored: z.number().int(),
      total: z.number().int()
    })
  }))
  async summary(ctx: Context) {
    try {
      const result = await shareReportService.summary()
      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: '获取投诉统计成功',
        data: result
      })
    } catch (e: unknown) {
      ctx.body = ctxBody({
        success: false,
        code: (e as any)?.code || ResponseCode.INTERNAL_ERROR,
        msg: getErrorMessage(e) || '获取投诉统计失败',
        data: null
      })
    }
  }
}

export default ShareReportController
