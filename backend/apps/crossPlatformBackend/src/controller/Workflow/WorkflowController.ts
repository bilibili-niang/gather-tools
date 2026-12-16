/**
 * Workflow 控制器（2026-10-19 S4）——工作流定义 CRUD / 运行 / 运行历史 / 节点类型注册表
 * 全部 jwtMust + roleMust('admin')（需求 §6）
 */
import { Context } from 'koa'
import { body, middlewares, responses, routeConfig, z } from 'koa-swagger-decorator'
import { jwtMust } from '@/middleware'
import { roleMust } from '@/middleware/permission'
import { ctxBody, ResponseCode } from '@/utils'
import { getErrorMessage } from '@/types/controller'
import { workflowService } from '@/service/Workflow/WorkflowService'
import { getNodeTypes } from '@/service/Workflow/nodeRegistry'
import {
  BatchDeleteRunsReq, BatchDeleteRunsRes, CancelRes, DefinitionListRes, DefinitionPayloadReq, DefinitionRes, IdBodyReq,
  NodeTypesRes, RunCreatedRes, RunDetailRes, RunReq
} from './type'
import { normalizePositiveInt as normalizePage } from '@behind/common'

export class WorkflowController {
  @routeConfig({ method: 'get', path: '/workflow/webhook-token', summary: '查看/生成工作流 webhook token', tags: ['工作流编排'] })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(DefinitionRes)
  async webhookToken(ctx: Context) {
    try {
      const q = ctx.query as any
      const id = Number(q.id)
      const token = await workflowService.getWebhookToken(id)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: 'ok', data: { token } })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: e?.message || '获取失败', data: null })
    }
  }

  @routeConfig({ method: 'post', path: '/workflow/webhook-token/reset', summary: '重置工作流 webhook token', tags: ['工作流编排'] })
  @middlewares([jwtMust, roleMust('admin')])
  @body(IdBodyReq)
  @responses(DefinitionRes)
  async webhookTokenReset(ctx: Context) {
    try {
      const { id } = ctx.parsed?.body as any
      const token = await workflowService.resetWebhookToken(id)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '已重置', data: { token } })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: e?.message || '重置失败', data: null })
    }
  }

  @routeConfig({ method: 'get', path: '/workflow/node-types', summary: '节点类型注册表（含 configSchema 动态表单定义）', tags: ['工作流编排'] })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(NodeTypesRes)
  async nodeTypes(ctx: Context) {
    ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取节点类型成功', data: getNodeTypes() })
  }

  @routeConfig({ method: 'get', path: '/workflow/list', summary: '工作流定义分页列表', tags: ['工作流编排'] })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(DefinitionListRes)
  async list(ctx: Context) {
    try {
      const q = ctx.query as any
      const data = await workflowService.list({
        current: normalizePage(q.current, 1),
        size: normalizePage(q.size, 20),
        keyword: q.keyword
      })
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取工作流列表成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || '获取工作流列表失败', data: null })
    }
  }

  @routeConfig({ method: 'post', path: '/workflow/create', summary: '创建工作流定义', tags: ['工作流编排'] })
  @middlewares([jwtMust, roleMust('admin')])
  @body(DefinitionPayloadReq)
  @responses(DefinitionRes)
  async create(ctx: Context) {
    try {
      const userId = ctx.state.user.id
      const data = ctx.parsed?.body as any
      const row = await workflowService.create(data, userId)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '工作流已创建', data: row })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: e?.message || '创建工作流失败', data: null })
    }
  }

  @routeConfig({ method: 'post', path: '/workflow/update', summary: '更新工作流定义', tags: ['工作流编排'] })
  @middlewares([jwtMust, roleMust('admin')])
  @body(DefinitionPayloadReq.extend({ id: z.number().int() }))
  @responses(DefinitionRes)
  async update(ctx: Context) {
    try {
      const data = ctx.parsed?.body as any
      const { id, ...payload } = data
      const row = await workflowService.update(id, payload)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '工作流已更新', data: row })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: e?.message || '更新工作流失败', data: null })
    }
  }

  @routeConfig({ method: 'post', path: '/workflow/delete', summary: '删除工作流定义（历史运行保留可读）', tags: ['工作流编排'] })
  @middlewares([jwtMust, roleMust('admin')])
  @body(IdBodyReq)
  @responses(DefinitionRes)
  async remove(ctx: Context) {
    try {
      const { id } = ctx.parsed?.body as any
      await workflowService.remove(id)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '工作流已删除', data: null })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: e?.message || '删除工作流失败', data: null })
    }
  }

  @routeConfig({ method: 'get', path: '/workflow/detail', summary: '工作流定义详情（画布回显）', tags: ['工作流编排'] })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(DefinitionRes)
  async detail(ctx: Context) {
    try {
      const q = ctx.query as any
      const row = await workflowService.detail(Number(q.id))
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取工作流详情成功', data: row })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: e?.message || '获取工作流详情失败', data: null })
    }
  }

  @routeConfig({ method: 'post', path: '/workflow/run', summary: '触发运行（秒回 runId，进度走 WS workflow:run:<runId>）', tags: ['工作流编排'] })
  @middlewares([jwtMust, roleMust('admin')])
  @body(RunReq)
  @responses(RunCreatedRes)
  async run(ctx: Context) {
    try {
      const userId = ctx.state.user.id
      const { definitionId, input } = ctx.parsed?.body as any
      const data = await workflowService.run(definitionId, input, userId)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '工作流已开始运行', data })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: e?.message || '触发运行失败', data: null })
    }
  }

  @routeConfig({ method: 'get', path: '/workflow/run/list', summary: '运行历史分页', tags: ['工作流编排'] })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(DefinitionListRes)
  async runList(ctx: Context) {
    try {
      const q = ctx.query as any
      const data = await workflowService.runList({
        current: normalizePage(q.current, 1),
        size: normalizePage(q.size, 20),
        definitionId: q.definitionId ? Number(q.definitionId) : undefined,
        status: q.status
      })
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取运行历史成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || '获取运行历史失败', data: null })
    }
  }

  @routeConfig({ method: 'get', path: '/workflow/run/detail', summary: '运行详情（含全部步骤 I/O）', tags: ['工作流编排'] })
  @middlewares([jwtMust, roleMust('admin')])
  @responses(RunDetailRes)
  async runDetail(ctx: Context) {
    try {
      const q = ctx.query as any
      const data = await workflowService.runDetail(Number(q.runId))
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取运行详情成功', data })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: e?.message || '获取运行详情失败', data: null })
    }
  }

  /**
   * Webhook 触发入口（免登录，token 即凭证）：外部系统调用即触发工作流。
   * input 取 body(JSON) 与 query 合并；与 cron 同互斥语义（上一轮未结束返回 skipped）。
   */
  @routeConfig({ method: 'post', path: '/workflow/hook/:token', summary: 'Webhook 触发工作流（外部调用，token 即凭证）', tags: ['工作流编排'] })
  @responses(RunCreatedRes)
  async webhook(ctx: Context) {
    try {
      const token = (ctx.params as any).token
      const body = (ctx.request.body || {}) as Record<string, any>
      const input = { ...(body as any), ...(ctx.query as any) }
      const result = await workflowService.runByWebhook(token, input)
      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: result.skipped ? '上一轮仍在运行，跳过本次触发' : '已触发',
        data: result
      })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: e?.message || '触发失败', data: null })
    }
  }

  @routeConfig({ method: 'post', path: '/workflow/run/batch-delete', summary: '批量真删除运行记录（含步骤日志；运行中的跳过）', tags: ['工作流编排'] })
  @middlewares([jwtMust, roleMust('admin')])
  @body(BatchDeleteRunsReq)
  @responses(BatchDeleteRunsRes)
  async batchDeleteRuns(ctx: Context) {
    try {
      const { ids } = ctx.parsed?.body as any
      const data = await workflowService.deleteRuns(ids)
      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: data.skippedRunning > 0
          ? `已删除 ${data.deleted} 条（${data.skippedRunning} 条运行中已跳过，可先取消再删）`
          : `已删除 ${data.deleted} 条运行记录`,
        data
      })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: e?.message || '批量删除失败', data: null })
    }
  }

  @routeConfig({ method: 'post', path: '/workflow/run/cancel', summary: '取消运行中的 run', tags: ['工作流编排'] })
  @middlewares([jwtMust, roleMust('admin')])
  @body(IdBodyReq)
  @responses(CancelRes)
  async cancel(ctx: Context) {
    try {
      const { id } = ctx.parsed?.body as any
      const data = await workflowService.cancel(id)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: data.cancelled ? '已取消' : '运行不在进行中', data })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: e?.message || '取消失败', data: null })
    }
  }
}

/** 局部小工具已内联：update body 的 id 字段直接 z.number().int() */
