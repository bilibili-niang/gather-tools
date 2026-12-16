import { middlewares, routeConfig } from 'koa-swagger-decorator'
import { Context } from 'koa'
import { ctxBody, ResponseCode } from '@/utils'
import { jwtMust } from '@/middleware'
import { roleMust } from '@/middleware/permission'
import { getErrorMessage } from '@/types/controller'
import { providerConfigService } from '@/service/PanCrawl/search/providerConfigService'
import type { ProviderConfigInput, ProviderConfig } from '@/service/PanCrawl/search/providerConfigService'

const maskProvider = (provider: ProviderConfig | undefined) => {
  if (!provider) return provider
  return {
    ...provider,
    config: Object.fromEntries(Object.entries(provider.config || {}).map(([key, value]) =>
      /apikey|api_key|token|secret/i.test(key) ? [key, value ? '******' : value] : [key, value]
    ))
  }
}

const maskProviders = (providers: ProviderConfig[]) => providers.map(maskProvider)

class SearchProviderController {
  @routeConfig({
    method: 'get',
    path: '/pan-crawl/search-providers',
    summary: '获取所有搜索提供者配置',
    tags: ['搜索接口配置']
  })
  @middlewares([jwtMust, roleMust('admin')])
  async listProviders(ctx: Context) {
    try {
      const providers = await providerConfigService.getProviders()
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取搜索提供者成功', data: maskProviders(providers) })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: '获取搜索提供者失败', data: getErrorMessage(e) })
    }
  }

  @routeConfig({
    method: 'get',
    path: '/pan-crawl/search-providers/default',
    summary: '获取默认搜索提供者',
    tags: ['搜索接口配置']
  })
  @middlewares([jwtMust, roleMust('admin')])
  async getDefaultProvider(ctx: Context) {
    try {
      const provider = await providerConfigService.getDefaultProvider()
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取默认搜索提供者成功', data: maskProvider(provider) || null })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: '获取默认搜索提供者失败', data: getErrorMessage(e) })
    }
  }

  @routeConfig({
    method: 'get',
    path: '/pan-crawl/search-providers/:id',
    summary: '获取单个搜索提供者配置',
    tags: ['搜索接口配置']
  })
  @middlewares([jwtMust, roleMust('admin')])
  async getProvider(ctx: Context) {
    try {
      const { id } = ctx.params as any
      const provider = await providerConfigService.getProvider(id)
      if (!provider) {
        ctx.body = ctxBody({ success: false, code: ResponseCode.NOT_FOUND, msg: '搜索提供者不存在', data: null })
        return
      }
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取搜索提供者成功', data: maskProvider(provider) })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: '获取搜索提供者失败', data: getErrorMessage(e) })
    }
  }

  @routeConfig({
    method: 'post',
    path: '/pan-crawl/search-providers',
    summary: '添加搜索提供者配置',
    tags: ['搜索接口配置']
  })
  @middlewares([jwtMust, roleMust('admin')])
  async addProvider(ctx: Context) {
    try {
      const data = ctx.request.body as ProviderConfigInput
      const provider = await providerConfigService.addProvider(data)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '添加搜索提供者成功', data: maskProvider(provider) })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: e?.message || '添加搜索提供者失败', data: null })
    }
  }

  @routeConfig({
    method: 'put',
    path: '/pan-crawl/search-providers/:id',
    summary: '更新搜索提供者配置',
    tags: ['搜索接口配置']
  })
  @middlewares([jwtMust, roleMust('admin')])
  async updateProvider(ctx: Context) {
    try {
      const { id } = ctx.params as any
      const data = ctx.request.body as Partial<ProviderConfigInput>
      const provider = await providerConfigService.updateProvider(id, data)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '更新搜索提供者成功', data: maskProvider(provider) })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: e?.message || '更新搜索提供者失败', data: null })
    }
  }

  @routeConfig({
    method: 'delete',
    path: '/pan-crawl/search-providers/:id',
    summary: '删除搜索提供者配置',
    tags: ['搜索接口配置']
  })
  @middlewares([jwtMust, roleMust('admin')])
  async deleteProvider(ctx: Context) {
    try {
      const { id } = ctx.params as any
      await providerConfigService.deleteProvider(id)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '删除搜索提供者成功', data: null })
    } catch (e: any) {
      // 内置 provider 不可删 → 400 而非 500
      const isBuiltInReject = typeof e?.message === 'string' && e.message.includes('不可删除')
      const code = e?.code || (isBuiltInReject ? ResponseCode.BAD_REQUEST : ResponseCode.INTERNAL_ERROR)
      ctx.body = ctxBody({ success: false, code, msg: e?.message || '删除搜索提供者失败', data: null })
    }
  }

  @routeConfig({
    method: 'post',
    path: '/pan-crawl/search-providers/:id/set-default',
    summary: '设置默认搜索提供者',
    tags: ['搜索接口配置']
  })
  @middlewares([jwtMust, roleMust('admin')])
  async setDefaultProvider(ctx: Context) {
    try {
      const { id } = ctx.params as any
      await providerConfigService.setDefaultProvider(id)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '设置默认搜索提供者成功', data: null })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: e?.message || '设置默认搜索提供者失败', data: null })
    }
  }

  @routeConfig({
    method: 'post',
    path: '/pan-crawl/search-providers/:id/toggle',
    summary: '启用/禁用搜索提供者',
    tags: ['搜索接口配置']
  })
  @middlewares([jwtMust, roleMust('admin')])
  async toggleProvider(ctx: Context) {
    try {
      const { id } = ctx.params as any
      const { isEnabled } = ctx.request.body as { isEnabled: boolean }
      const provider = await providerConfigService.toggleProvider(id, isEnabled)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: `${isEnabled ? '启用' : '禁用'}搜索提供者成功`, data: maskProvider(provider) })
    } catch (e: any) {
      ctx.body = ctxBody({ success: false, code: e?.code || ResponseCode.INTERNAL_ERROR, msg: e?.message || '操作失败', data: null })
    }
  }

  @routeConfig({
    method: 'post',
    path: '/pan-crawl/search-providers/:id/test',
    summary: '测试搜索提供者连通性',
    tags: ['搜索接口配置']
  })
  @middlewares([jwtMust, roleMust('admin')])
  async testProvider(ctx: Context) {
    try {
      const { id } = ctx.params as any
      const result = await providerConfigService.testProvider(id)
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

export { SearchProviderController }