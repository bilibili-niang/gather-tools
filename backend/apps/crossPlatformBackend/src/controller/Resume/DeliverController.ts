/**
 * 投递记录 Controller（2026-11-12 扩展⑧投递追踪）
 *
 * 路由 /resume/deliver/*，全部 jwtMust + 归属取 JWT。
 * 契约见 .docs/11-12/简历模块扩展需求.md §6：list/create/update/delete。
 */
import { Context } from 'koa'
import { body, middlewares, ParsedArgs, responses, routeConfig } from 'koa-swagger-decorator'
import { z } from 'koa-swagger-decorator'
import { ctxBody, ResponseCode } from '@/utils'
import { jwtMust } from '@/middleware'
import { headerParams, paginationQuery } from '@/controller/common'
import { commonResponse } from '@/controller/common'
import { error as logError } from '@/config/log4j'
import { KoaContextWithUser } from '@/types'
import ResumeDeliver from '@/schema/resume/ResumeDeliver'
import Resume from '@/schema/resume'
import { Op } from 'sequelize'
// 投递状态枚举/文案自 2026-11-19 从 @zandian/contracts 派生（总案 P3 契约化）——
// 此前后端 DELIVER_STATUS + DELIVER_STATUS_LABELS + 前端 STATUS_OPTIONS 三处双写
import { DELIVER_STATUS, DELIVER_STATUS_LABELS, isDeliverStatus } from '@zandian/contracts'
import { normalizePositiveInt as normalizePage } from '@behind/common'

export { DELIVER_STATUS, DELIVER_STATUS_LABELS }

const deliverCreateReq = z.object({
  resumeId: z.string().min(1),
  company: z.string().trim().min(1).max(255),
  position: z.string().trim().max(255).optional()
})

const deliverUpdateReq = z.object({
  status: z.number().int().refine(isDeliverStatus).optional(),
  company: z.string().trim().min(1).max(255).optional(),
  position: z.string().trim().max(255).optional()
})

const deliverListQuery = paginationQuery()

const deliverListRes = commonResponse({
  data: z.object({
    records: z.array(z.object({}).passthrough()),
    total: z.number(),
    current: z.number(),
    size: z.number(),
    pages: z.number()
  })
})

const deliverCreateRes = commonResponse({
  data: z.object({}).passthrough()
})

const deliverUpdateRes = commonResponse({
  data: z.object({}).passthrough()
})

const deliverDeleteRes = commonResponse({
  data: z.null()
})

class ResumeDeliverController {
  /**
   * 投递记录列表（本人全量，支持 status 筛选）
   */
  @routeConfig({
    method: 'get',
    path: '/resume/deliver/list',
    summary: '投递记录列表',
    tags: ['简历', '投递'],
    request: {
      headers: headerParams(),
      query: deliverListQuery
    }
  })
  @middlewares([jwtMust])
  @responses(deliverListRes)
  async list(ctx: Context) {
    try {
      const userId = (ctx as KoaContextWithUser).decode?.id
      if (!userId) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.UNAUTHORIZED, msg: '未登录或凭证无效', data: null })
        return
      }

      const { size, page, current } = (ctx as KoaContextWithUser).parsed?.query || { size: 20, page: 1 }
      const pageNum = normalizePage(current || page || 1, 1, 100000)
      const sizeNum = normalizePage(size, 50, 200)

      const where: Record<string, unknown> = { userId }
      // status 走原生 ctx.query (parsed.query 不含自定义字段)
      const statusRaw = ctx.query.status
      if (typeof statusRaw === 'string' && /^[0-4]$/.test(statusRaw)) {
        where.status = Number(statusRaw)
      }

      const { rows, count } = await ResumeDeliver.findAndCountAll({
        where,
        limit: sizeNum,
        offset: (pageNum - 1) * sizeNum,
        order: [['updatedAt', 'DESC']]
      })

      // 简历标题联查（简历被删 → 显示「已删除简历」，记录保留）
      const resumeIds = [...new Set(rows.map(r => String((r as any).resumeId)))]
      const resumes = resumeIds.length
        ? await Resume.findAll({ attributes: ['id', 'title'], where: { id: { [Op.in]: resumeIds } } })
        : []
      const titleMap = new Map(resumes.map(r => [String((r as any).id), (r as any).title]))

      const records = rows.map(r => {
        const plain = typeof (r as any).toJSON === 'function' ? (r as any).toJSON() : (r as any)
        return {
          ...plain,
          statusLabel: DELIVER_STATUS_LABELS[plain.status] || '未知',
          resumeTitle: titleMap.get(String(plain.resumeId)) || '已删除简历'
        }
      })

      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: '获取投递记录成功',
        data: {
          records,
          total: count,
          current: pageNum,
          size: sizeNum,
          pages: Math.ceil(count / sizeNum) || 1
        }
      })
    } catch (e: unknown) {
      const error = e as { message?: string }
      logError('[ResumeDeliver] 列表失败:', error?.message || String(e))
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: '获取投递记录失败', data: null })
    }
  }

  /**
   * 新增投递记录
   */
  @routeConfig({
    method: 'post',
    path: '/resume/deliver/create',
    summary: '新增投递记录',
    tags: ['简历', '投递'],
    request: { headers: headerParams() }
  })
  @body(deliverCreateReq)
  @middlewares([jwtMust])
  @responses(deliverCreateRes)
  async create(ctx: Context, args: ParsedArgs<{ resumeId: string; company: string; position?: string }>) {
    try {
      const userId = (ctx as KoaContextWithUser).decode?.id
      if (!userId) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.UNAUTHORIZED, msg: '未登录或凭证无效', data: null })
        return
      }

      const resumeId = String(args.body?.resumeId || '')
      const company = String(args.body?.company || '').trim()
      // 简历归属校验（不存在或非本人拒绝）
      const resume = await Resume.findOne({ where: { id: resumeId, userId } })
      if (!resume) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.NOT_FOUND, msg: '简历不存在或无权操作', data: null })
        return
      }

      const record = await ResumeDeliver.create({
        resumeId,
        userId,
        company,
        position: args.body?.position?.trim() || '',
        status: DELIVER_STATUS.DELIVERING,
        timeline: [{ at: new Date().toISOString(), action: '创建投递记录' }]
      })

      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: '创建成功',
        data: typeof (record as any).toJSON === 'function' ? (record as any).toJSON() : record
      })
    } catch (e: unknown) {
      const error = e as { message?: string }
      logError('[ResumeDeliver] 创建失败:', error?.message || String(e))
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: '创建投递记录失败', data: null })
    }
  }

  /**
   * 更新投递记录（status/company/position；status 变更追加时间线）
   */
  @routeConfig({
    method: 'patch',
    path: '/resume/deliver/update/:id',
    summary: '更新投递记录',
    tags: ['简历', '投递'],
    request: { headers: headerParams() }
  })
  @body(deliverUpdateReq)
  @middlewares([jwtMust])
  @responses(deliverUpdateRes)
  async update(ctx: Context, args: ParsedArgs<{ status?: number; company?: string; position?: string }>) {
    try {
      const userId = (ctx as KoaContextWithUser).decode?.id
      if (!userId) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.UNAUTHORIZED, msg: '未登录或凭证无效', data: null })
        return
      }

      const id = ctx.params.id
      const record = await ResumeDeliver.findOne({ where: { id: String(id || ''), userId } })
      if (!record) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.NOT_FOUND, msg: '投递记录不存在', data: null })
        return
      }

      const updateData: Record<string, unknown> = {}
      const status = args.body?.status
      if (status !== undefined && status >= 0 && status <= 4) {
        updateData.status = status
      }
      if (args.body?.company !== undefined) updateData.company = args.body.company.trim()
      if (args.body?.position !== undefined) updateData.position = args.body.position.trim()

      // status 变更追加时间线
      const timeline = Array.isArray((record as any).timeline) ? [...(record as any).timeline] : []
      if (updateData.status !== undefined) {
        timeline.push({ at: new Date().toISOString(), action: `状态变更为「${DELIVER_STATUS_LABELS[updateData.status as number]}」` })
      }

      await record.update({ ...updateData, timeline })

      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: '更新成功',
        data: typeof (record as any).toJSON === 'function' ? (record as any).toJSON() : record
      })
    } catch (e: unknown) {
      const error = e as { message?: string }
      logError('[ResumeDeliver] 更新失败:', error?.message || String(e))
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: '更新投递记录失败', data: null })
    }
  }

  /**
   * 删除投递记录
   */
  @routeConfig({
    method: 'delete',
    path: '/resume/deliver/delete/:id',
    summary: '删除投递记录',
    tags: ['简历', '投递'],
    request: { headers: headerParams() }
  })
  @middlewares([jwtMust])
  @responses(deliverDeleteRes)
  async remove(ctx: Context) {
    try {
      const userId = (ctx as KoaContextWithUser).decode?.id
      if (!userId) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.UNAUTHORIZED, msg: '未登录或凭证无效', data: null })
        return
      }

      const count = await ResumeDeliver.destroy({ where: { id: String(ctx.params.id || ''), userId } })
      if (count === 0) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.NOT_FOUND, msg: '投递记录不存在', data: null })
        return
      }

      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '删除成功', data: null })
    } catch (e: unknown) {
      const error = e as { message?: string }
      logError('[ResumeDeliver] 删除失败:', error?.message || String(e))
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: '删除投递记录失败', data: null })
    }
  }
}

export { ResumeDeliverController }
export const resumeDeliverController = new ResumeDeliverController()
