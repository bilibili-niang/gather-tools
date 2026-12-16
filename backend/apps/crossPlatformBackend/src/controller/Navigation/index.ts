import { body, middlewares, responses, routeConfig, z } from 'koa-swagger-decorator'
import { Context } from 'koa'
import { ctxBody, ResponseCode } from '@/utils'
import { commonResponse } from '@/controller/common'
import { navigationService } from '@/service/NavigationService'
import {
  NavigationQuery,
  NavigationParams,
  CreateNavigationBody,
  UpdateNavigationBody,
  DeleteNavigationResult
} from '@/types/navigation'
import { getErrorMessage } from '@/types/controller'
import { normalizePositiveInt } from '@behind/common'
import { jwtMust } from '@/middleware'
import { roleMust } from '@/middleware/permission'

class NavigationController {
  @routeConfig({
    method: 'get',
    path: '/navigation/actived',
    summary: '获取当前激活的导航配置（仅返回一条）',
    tags: ['装修-系统装修'],
    request: {
      query: z.object({
        scene: z.string().optional(),
        origin: z.string().optional()
      })
    }
  })
  @responses(commonResponse({ data: z.object({ items: z.record(z.any()) }) }))
  async actived(ctx: Context) {
    try {
      const { origin, scene } = ctx.parsed?.query as NavigationQuery
      const resolvedScene = typeof scene !== 'undefined' && scene !== null && scene !== ''
        ? String(scene)
        : (typeof origin !== 'undefined' && origin !== null && origin !== '' ? String(origin) : undefined)

      if (!resolvedScene) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.BAD_REQUEST, msg: 'scene 必传（可使用 origin 作为别名）', data: null })
        return
      }

      const data = await navigationService.getActiveNavigation(resolvedScene)
      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: data.items ? '获取已激活导航成功' : '未找到已激活导航，返回空配置',
        data
      })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: '获取已激活导航失败', data: getErrorMessage(e) })
    }
  }

  @routeConfig({ method: 'post', path: '/navigation/create', summary: '创建导航配置', tags: ['装修-系统装修'] })
  @middlewares([jwtMust, roleMust('admin')])
  @body(z.object({
    name: z.string().nonempty(),
    scene: z.string().nonempty(),
    status: z.coerce.number().default(0),
    editUser: z.string().optional(),
    config: z.union([z.string(), z.record(z.any())]).optional(),
    description: z.string().optional()
  }))
  async create(ctx: Context) {
    try {
      const data = ctx.parsed?.body as CreateNavigationBody
      const res = await navigationService.create(data)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '创建导航成功', data: res })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: '创建导航失败', data: getErrorMessage(e) })
    }
  }

  @routeConfig({ method: 'put', path: '/navigation/:id', summary: '更新导航配置', tags: ['装修-系统装修'] })
  @middlewares([jwtMust, roleMust('admin')])
  @body(z.object({
    id: z.string().optional(),
    name: z.string().optional(),
    scene: z.string().optional(),
    status: z.coerce.number().optional(),
    editUser: z.string().optional(),
    config: z.union([z.string(), z.record(z.any())]).optional(),
    description: z.string().optional()
  }))
  async update(ctx: Context) {
    try {
      const pathId = (ctx.params as NavigationParams)?.id
      const { id: bodyId, ...rest } = ctx.parsed?.body as UpdateNavigationBody
      const id = String(pathId || bodyId || '')
      if (!id) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.BAD_REQUEST, msg: '缺少更新目标，id 必须在路径中提供', data: null })
        return
      }

      const latest = await navigationService.update(id, rest)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '更新导航成功', data: latest })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: '更新导航失败', data: getErrorMessage(e) })
    }
  }

  @routeConfig({
    method: 'delete',
    path: '/navigation/delete',
    summary: '删除导航配置',
    tags: ['装修-系统装修'],
    request: { query: z.object({ id: z.string().nonempty() }) }
  })
  @middlewares([jwtMust, roleMust('admin')])
  async delete(ctx: Context) {
    try {
      const { id } = ctx.parsed?.query as NavigationQuery
      const result: DeleteNavigationResult = await navigationService.delete(id)
      if (!result.success) {
        const forbidden = result.message?.includes('使用中')
        ctx.body = ctxBody({ success: false, code: forbidden ? ResponseCode.FORBIDDEN : ResponseCode.NOT_FOUND, msg: result.message, data: { id } })
        return
      }
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '删除导航成功', data: { id } })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: '删除导航失败', data: getErrorMessage(e) })
    }
  }

  @routeConfig({
    method: 'get',
    path: '/navigation/detail',
    summary: '导航配置详情',
    tags: ['装修-系统装修'],
    request: { query: z.object({ id: z.string().nonempty() }) }
  })
  async detail(ctx: Context) {
    try {
      const { id } = ctx.parsed?.query as NavigationQuery
      const detail = await navigationService.getDetail(id)
      if (!detail) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.NOT_FOUND, msg: '指定导航不存在', data: null })
        return
      }
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取导航详情成功', data: detail })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: '获取导航详情失败', data: getErrorMessage(e) })
    }
  }

  @routeConfig({
    method: 'get',
    path: '/navigation/list',
    summary: '导航配置列表（分页）',
    tags: ['装修-系统装修'],
    request: {
      query: z.object({
        scene: z.string().optional(),
        name: z.string().optional(),
        status: z.coerce.number().optional(),
        size: z.coerce.number().default(20).transform((v) => normalizePositiveInt(v, 20)),
        page: z.coerce.number().default(1).transform((v) => normalizePositiveInt(v, 1))
      })
    }
  })
  async list(ctx: Context) {
    try {
      const { size, page, scene, name, status } = ctx.parsed?.query as NavigationQuery
      const result = await navigationService.getList({ scene, name, status }, Number(page), Number(size))
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取导航列表成功', data: result })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: '获取导航列表失败', data: getErrorMessage(e) })
    }
  }
}

export { NavigationController }
