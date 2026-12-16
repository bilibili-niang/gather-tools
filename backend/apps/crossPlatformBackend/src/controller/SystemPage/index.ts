import { body, routeConfig, z, middlewares } from 'koa-swagger-decorator'
import { Context } from 'koa'
import { ctxBody, ResponseCode } from '@/utils'
import { systemPageService } from '@/service/SystemPageService'
import {
  CreateSystemPageBody,
  UpdateSystemPageBody,
  SystemPageQuery,
  SystemPageParams,
  DeleteResult
} from '@/types/systemPage'
import { normalizePositiveInt } from '@behind/common'
import { jwtMust } from '@/middleware'
import { roleMust } from '@/middleware/permission'

class SystemPageController {
  @routeConfig({
    method: 'post',
    path: '/system-page/create',
    summary: '创建系统页面',
    tags: ['装修-系统装修']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @body(z.object({
    scene: z.string().nonempty(),
    key: z.string().optional(),
    title: z.string().nonempty(),
    tags: z.string().optional(),
    decorate: z.union([z.string(), z.record(z.unknown())]).optional(),
    origin: z.coerce.number().optional(),
    version: z.string().optional(),
    tenantId: z.string().optional(),
    editUser: z.string().optional(),
    description: z.string().optional(),
    createUser: z.string().optional()
  }))
  async create(ctx: Context) {
    try {
      const data = ctx.parsed?.body as CreateSystemPageBody
      const detail = await systemPageService.createSystemPage(data)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '创建系统页面成功', data: detail })
    } catch (e: unknown) {
      const error = e instanceof Error ? e.message : String(e)
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: '创建系统页面失败', data: error })
    }
  }

  @routeConfig({
    method: 'put',
    path: '/system-page/update/:id',
    summary: '更新系统页面',
    tags: ['装修-系统装修']
  })
  @middlewares([jwtMust, roleMust('admin')])
  @body(z.object({
    id: z.string().optional(),
    scene: z.string().optional(),
    key: z.string().optional(),
    title: z.string().optional(),
    tags: z.string().optional(),
    decorate: z.union([z.string(), z.record(z.unknown())]).optional(),
    origin: z.coerce.number().optional(),
    version: z.string().optional(),
    tenantId: z.string().optional(),
    editUser: z.string().optional(),
    description: z.string().optional(),
    updateUser: z.string().optional()
  }))
  async update(ctx: Context) {
    try {
      const pathId = (ctx.params as SystemPageParams)?.id
      const { id: bodyId, ...rest } = ctx.parsed?.body as UpdateSystemPageBody
      const id = String(pathId || bodyId || '')

      if (!id) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.BAD_REQUEST, msg: '缺少更新目标，id 必须在路径中提供', data: null })
        return
      }

      const detail = await systemPageService.updateSystemPage(id, rest)
      if (!detail) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.NOT_FOUND, msg: '更新失败，记录不存在', data: null })
        return
      }

      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '更新系统页面成功', data: detail })
    } catch (e: unknown) {
      const error = e instanceof Error ? e.message : String(e)
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: '更新系统页面失败', data: error })
    }
  }

  @routeConfig({
    method: 'delete',
    path: '/system-page/delete',
    summary: '删除系统页面',
    tags: ['装修-系统装修'],
    request: { query: z.object({ id: z.string().nonempty() }) }
  })
  @middlewares([jwtMust, roleMust('admin')])
  async delete(ctx: Context) {
    try {
      const { id } = ctx.parsed?.query as SystemPageQuery
      const result: DeleteResult = await systemPageService.deleteSystemPage(id)
      if (!result.success) {
        const code = result.msg === '系统默认页面不可删除' ? ResponseCode.FORBIDDEN : ResponseCode.NOT_FOUND
        ctx.body = ctxBody({ success: false, code, msg: result.msg, data: { id } })
        return
      }

      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '删除系统页面成功', data: { id } })
    } catch (e: unknown) {
      const error = e instanceof Error ? e.message : String(e)
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: '删除系统页面失败', data: error })
    }
  }

  @routeConfig({
    method: 'get',
    path: '/system-page/detail',
    summary: '系统页面详情',
    tags: ['装修-系统装修'],
    request: { query: z.object({ id: z.string().nonempty() }) }
  })
  @middlewares([jwtMust])
  async detail(ctx: Context) {
    try {
      const { id } = ctx.parsed?.query as SystemPageQuery
      const detail = await systemPageService.getSystemPageDetail(id)

      if (!detail) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.NOT_FOUND, msg: '指定页面不存在', data: null })
        return
      }

      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取系统页面详情成功', data: detail })
    } catch (e: unknown) {
      const error = e instanceof Error ? e.message : String(e)
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: '获取系统页面详情失败', data: error })
    }
  }

  @routeConfig({
    method: 'get',
    path: '/system-page/list',
    summary: '系统页面列表（分页）',
    tags: ['装修-系统装修'],
    request: {
      query: z.object({
        scene: z.string().optional(),
        name: z.string().optional(),
        size: z.coerce.number().default(20).transform((v) => normalizePositiveInt(v, 20)),
        page: z.coerce.number().default(1).transform((v) => normalizePositiveInt(v, 1))
      })
    }
  })
  @middlewares([jwtMust])
  async list(ctx: Context) {
    try {
      const { size, page, name, scene } = ctx.parsed?.query as SystemPageQuery
      const result = await systemPageService.getSystemPageList({ scene, name }, Number(page), Number(size))
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取系统页面列表成功', data: result })
    } catch (e: unknown) {
      const error = e instanceof Error ? e.message : String(e)
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: '获取系统页面列表失败', data: error })
    }
  }
}

export { SystemPageController }
