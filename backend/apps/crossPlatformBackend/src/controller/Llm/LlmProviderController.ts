import { middlewares, routeConfig } from 'koa-swagger-decorator'
import { Context } from 'koa'
import { ctxBody, ResponseCode } from '@/utils'
import { jwtMust } from '@/middleware'
import { roleMust } from '@/middleware/permission'
import { getErrorMessage } from '@/types/controller'
import { chat } from '@/service/Llm/llmClient'
import { llmProviderConfigService, maskApiKey } from '@/service/Llm/llmProviderConfigService'
import { getTodayUsage } from '@/service/Llm/usageLedger'
import type { LlmProviderRecord, LlmProviderInput } from '@/service/Llm/llmProviderConfigService'

const maskRecord = (record: LlmProviderRecord) => ({ ...record, apiKey: maskApiKey(record.apiKey) })

class LlmProviderController {
  /** 今日 LLM 用量台账（T2-12：调用数/token/估算费用；cron_config llm_usage:{date} 单一数据源） */
  @routeConfig({
    method: 'get',
    path: '/llm/usage/today',
    summary: '今日 LLM 用量（调用数/token/估算费用）',
    tags: ['AI 供应商']
  })
  @middlewares([jwtMust, roleMust('admin')])
  async todayUsage(ctx: Context) {
    try {
      const data = await getTodayUsage()
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: 'ok', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: getErrorMessage(e) || '用量查询失败', data: null })
    }
  }


  @routeConfig({
    method: 'get',
    path: '/llm/providers',
    summary: '获取所有 LLM 供应商配置',
    tags: ['AI 供应商']
  })
  @middlewares([jwtMust, roleMust('admin')])
  async listProviders(ctx: Context) {
    try {
      const providers = await llmProviderConfigService.getProviders()
      // SearchTable 分页契约（§8.3）：内置固定 4 条，不做真实分页，直接全量包 records
      ctx.body = ctxBody({
        success: true,
        code: ResponseCode.OK,
        msg: '获取 LLM 供应商成功',
        data: {
          records: providers.map(maskRecord),
          total: providers.length,
          current: 1,
          size: providers.length
        }
      })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: '获取 LLM 供应商失败', data: getErrorMessage(e) })
    }
  }

  @routeConfig({
    method: 'get',
    path: '/llm/providers/default',
    summary: '获取默认 LLM 供应商',
    tags: ['AI 供应商']
  })
  @middlewares([jwtMust, roleMust('admin')])
  async getDefaultProvider(ctx: Context) {
    try {
      const provider = await llmProviderConfigService.getDefaultProvider()
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取默认 LLM 供应商成功', data: provider ? maskRecord(provider) : null })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: '获取默认 LLM 供应商失败', data: getErrorMessage(e) })
    }
  }

  @routeConfig({
    method: 'put',
    path: '/llm/providers/:id',
    summary: '更新 LLM 供应商配置（名称/密钥/启停/默认）',
    tags: ['AI 供应商']
  })
  @middlewares([jwtMust, roleMust('admin')])
  async updateProvider(ctx: Context) {
    try {
      const { id } = ctx.params as any
      const raw = ctx.request.body as LlmProviderInput
      // 前端回传 ****** 时保留库中原 key 不覆盖
      const current = await llmProviderConfigService.getProvider(id)
      const input: LlmProviderInput = {
        ...raw,
        apiKey: llmProviderConfigService.normalizeApiKey(raw.apiKey, current?.apiKey)
      }
      const provider = await llmProviderConfigService.updateProvider(id, input)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '更新 LLM 供应商成功', data: maskRecord(provider) })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: e?.message || '更新 LLM 供应商失败', data: null })
    }
  }

  @routeConfig({
    method: 'post',
    path: '/llm/providers/:id/set-default',
    summary: '设置默认 LLM 供应商',
    tags: ['AI 供应商']
  })
  @middlewares([jwtMust, roleMust('admin')])
  async setDefaultProvider(ctx: Context) {
    try {
      const { id } = ctx.params as any
      await llmProviderConfigService.setDefaultProvider(id)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '设置默认 LLM 供应商成功', data: null })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: e?.message || '设置默认 LLM 供应商失败', data: null })
    }
  }

  @routeConfig({
    method: 'post',
    path: '/llm/providers/:id/toggle',
    summary: '启用/禁用 LLM 供应商',
    tags: ['AI 供应商']
  })
  @middlewares([jwtMust, roleMust('admin')])
  async toggleProvider(ctx: Context) {
    try {
      const { id } = ctx.params as any
      const { isEnabled } = ctx.request.body as { isEnabled: boolean }
      const provider = await llmProviderConfigService.toggleProvider(id, isEnabled)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: `${isEnabled ? '启用' : '禁用'} LLM 供应商成功`, data: maskRecord(provider) })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: e?.message || '操作失败', data: null })
    }
  }

  @routeConfig({
    method: 'post',
    path: '/llm/providers/:id/test',
    summary: '测试 LLM 供应商连通性（发一次最小对话）',
    tags: ['AI 供应商']
  })
  @middlewares([jwtMust, roleMust('admin')])
  async testProvider(ctx: Context) {
    try {
      const { id } = ctx.params as any
      const result = await llmProviderConfigService.testProvider(id, async (adapterId) => {
        // chat 内部按 provider 覆盖解析该适配器对应的 DB 供应商记录——测的就是实际生效的 key
        const { text } = await chat({
          system: 'You are a health probe.',
          user: 'Reply with just OK',
          maxTokens: 512,
          provider: adapterId
        })
        return text
      })
      ctx.body = ctxBody({
        success: result.success,
        code: result.success ? ResponseCode.OK : ResponseCode.INTERNAL_ERROR,
        msg: result.message,
        data: result
      })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: e?.message || '测试失败', data: null })
    }
  }
}

export { LlmProviderController }
