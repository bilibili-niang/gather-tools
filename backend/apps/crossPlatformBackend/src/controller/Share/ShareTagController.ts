/**
 * ShareTag Controller - 分享标签（字典式两级：类型 → 标签）
 *
 * 公开读取（C 端筛选/展示）+ 管理端 CRUD（roleMust('admin')）
 * 内置标签（初始词表）不可删除；资源打标走 /admin/share/:id/tags 覆盖式接口
 */

import { responses, routeConfig, z, body, middlewares, ParsedArgs } from 'koa-swagger-decorator'
import { Context } from 'koa'
import { ctxBody, ResponseCode } from '@/utils'
import { commonResponse } from '@/controller/common'
import { shareTagService } from '@/service/Share/ShareTagService'
import { getErrorMessage } from '@/types/controller'
import { jwtMust } from '@/middleware'
import { roleMust } from '@/middleware/permission'

class ShareTagController {
  /** 类型+标签全量（含引用数），公开：C 端筛选项与后台标签管理页共用 */
  @routeConfig({
    method: 'get',
    path: '/share/tag/list',
    summary: '标签全量列表（按类型分组，公开）',
    tags: ['资源分享-标签']
  })
  @responses(commonResponse({ data: z.array(z.any()) }))
  async listAll(ctx: Context) {
    try {
      const data = await shareTagService.getTypesWithTags()
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取标签列表成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: '获取标签列表失败', data: getErrorMessage(e) })
    }
  }

  @routeConfig({
    method: 'post',
    path: '/share/tag/type/create',
    summary: '新增标签类型',
    tags: ['资源分享-标签']
  })
  @body(z.object({ name: z.string().min(1).max(20) }))
  @middlewares([jwtMust, roleMust('admin')])
  async createType(ctx: Context, args: ParsedArgs<{ name: string }>) {
    try {
      const type = await shareTagService.createType(args.body.name)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '创建标签类型成功', data: type })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.BAD_REQUEST, msg: getErrorMessage(e), data: null })
    }
  }

  @routeConfig({
    method: 'post',
    path: '/share/tag/create',
    summary: '新增标签',
    tags: ['资源分享-标签']
  })
  @body(z.object({ typeId: z.string().min(1), name: z.string().min(1).max(20) }))
  @middlewares([jwtMust, roleMust('admin')])
  async createTag(ctx: Context, args: ParsedArgs<{ typeId: string; name: string }>) {
    try {
      const tag = await shareTagService.createTag(args.body.typeId, args.body.name)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '创建标签成功', data: tag })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.BAD_REQUEST, msg: getErrorMessage(e), data: null })
    }
  }

  @routeConfig({
    method: 'put',
    path: '/share/tag/update/:id',
    summary: '重命名标签',
    tags: ['资源分享-标签']
  })
  @body(z.object({ name: z.string().min(1).max(20) }))
  @middlewares([jwtMust, roleMust('admin')])
  async updateTag(ctx: Context, args: ParsedArgs<{ name: string }>) {
    try {
      const { id } = ctx.params
      const tag = await shareTagService.updateTag(id, args.body.name)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '更新标签成功', data: tag })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.BAD_REQUEST, msg: getErrorMessage(e), data: null })
    }
  }

  @routeConfig({
    method: 'delete',
    path: '/share/tag/delete/:id',
    summary: '删除标签（内置标签不可删除）',
    tags: ['资源分享-标签']
  })
  @middlewares([jwtMust, roleMust('admin')])
  async deleteTag(ctx: Context) {
    try {
      const { id } = ctx.params
      await shareTagService.deleteTag(id)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '删除标签成功', data: null })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.BAD_REQUEST, msg: getErrorMessage(e), data: null })
    }
  }

  @routeConfig({
    method: 'put',
    path: '/admin/share/:id/tags',
    summary: '设置资源标签（覆盖式）',
    tags: ['资源分享-标签']
  })
  @body(z.object({ tagIds: z.array(z.string().min(1)).max(20) }))
  @middlewares([jwtMust, roleMust('admin')])
  async setShareTags(ctx: Context, args: ParsedArgs<{ tagIds: string[] }>) {
    try {
      const { id } = ctx.params
      // data 返回最终生效标签(非 null):前端响应链以 data!==null 判定成功
      const tags = await shareTagService.setShareTags(id, args.body.tagIds)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '设置标签成功', data: tags })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e), data: null })
    }
  }
}

export { ShareTagController }
