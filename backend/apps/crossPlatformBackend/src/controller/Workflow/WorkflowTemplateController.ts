/**
 * 邮件模板控制器（2026-10-19 P3 模板库）——CRUD，供模板管理页与 mailSend 节点消费
 */
import { Context } from 'koa'
import { body, middlewares, responses, routeConfig, z } from 'koa-swagger-decorator'
import { jwtMust } from '@/middleware'
import { roleMust } from '@/middleware/permission'
import { ctxBody, ResponseCode } from '@/utils'
import { BusinessError } from '@behind/utils'
import { normalizePositiveInt as normalizePage } from '@behind/common'
import WorkflowEmailTemplate from '@/schema/workflow/WorkflowEmailTemplate'
import { IdBodyReq } from './type'
import { TemplateListRes, TemplatePayloadReq, TemplateRes } from './type'

export class WorkflowTemplateController {
  @routeConfig({ method: 'get', path: '/workflow/template/list', summary: '邮件模板分页列表', tags: ['工作流编排'] })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(TemplateListRes)
  async list(ctx: Context) {
    try {
      const q = ctx.query as any
      const current = normalizePage(q.current, 1)
      const size = normalizePage(q.size, 20)
      const { rows, count } = await WorkflowEmailTemplate.findAndCountAll({
        order: [['id', 'DESC']],
        limit: size,
        offset: (current - 1) * size
      })
      ctx.body = ctxBody({
        success: true, code: ResponseCode.OK, msg: '获取模板列表成功',
        data: { records: rows.map(r => r.get({ plain: true })), total: count, current, size }
      })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: '获取模板列表失败', data: null })
    }
  }

  @routeConfig({ method: 'post', path: '/workflow/template/create', summary: '新建邮件模板', tags: ['工作流编排'] })
  @middlewares([jwtMust, roleMust('admin')])
  @body(TemplatePayloadReq)
  @responses(TemplateRes)
  async create(ctx: Context) {
    try {
      const payload = ctx.parsed?.body as any
      const row = await WorkflowEmailTemplate.create({
        name: payload.name,
        subjectTpl: payload.subjectTpl,
        bodyTpl: payload.bodyTpl,
        variables: payload.variables || [],
        source: payload.source || 'manual'
      } as never)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '模板已创建', data: row.get({ plain: true }) })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: e?.message || '创建模板失败', data: null })
    }
  }

  @routeConfig({ method: 'post', path: '/workflow/template/update', summary: '更新邮件模板', tags: ['工作流编排'] })
  @middlewares([jwtMust, roleMust('admin')])
  @body(TemplatePayloadReq.extend({ id: z.number().int() }))
  @responses(TemplateRes)
  async update(ctx: Context) {
    try {
      const { id, ...payload } = ctx.parsed?.body as any
      const row = await WorkflowEmailTemplate.findByPk(id)
      if (!row) throw new BusinessError(`模板不存在：${id}`)
      await row.update({
        name: payload.name,
        subjectTpl: payload.subjectTpl,
        bodyTpl: payload.bodyTpl,
        variables: payload.variables || []
      } as never)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '模板已更新', data: row.get({ plain: true }) })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: e?.message || '更新模板失败', data: null })
    }
  }

  @routeConfig({ method: 'post', path: '/workflow/template/delete', summary: '删除邮件模板', tags: ['工作流编排'] })
  @middlewares([jwtMust, roleMust('admin')])
  @body(IdBodyReq)
  @responses(TemplateRes)
  async remove(ctx: Context) {
    try {
      const { id } = ctx.parsed?.body as any
      const row = await WorkflowEmailTemplate.findByPk(id)
      if (!row) throw new BusinessError(`模板不存在：${id}`)
      await row.destroy()
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '模板已删除', data: null })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: e?.message || '删除模板失败', data: null })
    }
  }

  @routeConfig({ method: 'get', path: '/workflow/template/detail', summary: '邮件模板详情', tags: ['工作流编排'] })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(TemplateRes)
  async detail(ctx: Context) {
    try {
      const q = ctx.query as any
      const row = await WorkflowEmailTemplate.findByPk(Number(q.id))
      if (!row) throw new BusinessError(`模板不存在：${q.id}`)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取模板详情成功', data: row.get({ plain: true }) })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: e?.message || '获取模板详情失败', data: null })
    }
  }
}
