/**
 * Search Provider API 客户端
 *
 * 搜索接口配置管理接口
 */

import { bridgeT, reqResolve } from '@pkg/utils'
import type { ResponseChain } from '@pkg/utils'
import request from '@/api/request'

export type SearchProviderType = 'serpapi' | 'bocha' | 'duckduckgo' | 'bing' | 'uapi' | 'baiduAiSearch' | 'tgChannel'

export interface SearchProviderConfig {
  id: string
  name: string
  type: SearchProviderType
  isEnabled: boolean
  isDefault: boolean
  priority: number
  config: Record<string, any>
  /** 是否内置 provider（不可删除） */
  isBuiltIn?: boolean
  createdAt?: string
  updatedAt?: string
}

export interface AddSearchProviderParams {
  name: string
  /** 内置 type 不可新增（前端会自动从 options 中过滤） */
  type: 'serpapi' | 'bocha' | 'duckduckgo'
  isEnabled?: boolean
  isDefault?: boolean
  priority?: number
  config: Record<string, any>
}

export interface UpdateSearchProviderParams {
  name?: string
  isEnabled?: boolean
  isDefault?: boolean
  priority?: number
  config?: Record<string, any>
}

/** 内置 provider 的 type 列表（前端不允许新增） */
export const BUILT_IN_PROVIDER_TYPES = ['duckduckgo', 'tgChannel'] as const

/** 非内置 type 列表（"新增 provider"下拉用） */
export const ADDABLE_PROVIDER_TYPES = ['serpapi', 'bocha'] as const

export const listSearchProviders = (): Promise<ResponseChain<SearchProviderConfig[]> | null> =>
  reqResolve(request.get('/api/pan-crawl/search-providers')).reqToast({ showSuccess: false, errorMsg: bridgeT('api.panCrawl.providerListFail', '获取搜索提供者列表失败') })

export const getSearchProvider = (id: string): Promise<ResponseChain<SearchProviderConfig> | null> =>
  reqResolve(request.get(`/api/pan-crawl/search-providers/${id}`)).reqToast({ showSuccess: false, errorMsg: bridgeT('api.panCrawl.providerDetailFail', '获取搜索提供者详情失败') })

export const addSearchProvider = (data: AddSearchProviderParams): Promise<ResponseChain<SearchProviderConfig> | null> =>
  reqResolve(request.post('/api/pan-crawl/search-providers', data)).reqToast({ successMsg: bridgeT('api.panCrawl.providerAdded', '添加搜索提供者成功'), errorMsg: bridgeT('api.panCrawl.providerAddFail', '添加搜索提供者失败') })

export const updateSearchProvider = (id: string, data: UpdateSearchProviderParams): Promise<ResponseChain<SearchProviderConfig> | null> =>
  reqResolve(request.put(`/api/pan-crawl/search-providers/${id}`, data)).reqToast({ successMsg: bridgeT('api.panCrawl.providerUpdated', '更新搜索提供者成功'), errorMsg: bridgeT('api.panCrawl.providerUpdateFail', '更新搜索提供者失败') })

export const deleteSearchProvider = (id: string): Promise<ResponseChain<null> | null> =>
  reqResolve(request.delete(`/api/pan-crawl/search-providers/${id}`)).reqToast({ successMsg: bridgeT('api.panCrawl.providerDeleted', '删除搜索提供者成功'), errorMsg: bridgeT('api.panCrawl.providerDeleteFail', '删除搜索提供者失败') })

export const setDefaultSearchProvider = (id: string): Promise<ResponseChain<null> | null> =>
  reqResolve(request.post(`/api/pan-crawl/search-providers/${id}/set-default`)).reqToast({ successMsg: bridgeT('api.panCrawl.providerDefaultOk', '设置默认搜索提供者成功'), errorMsg: bridgeT('api.panCrawl.providerDefaultFail', '设置默认搜索提供者失败') })

export const toggleSearchProvider = (id: string, isEnabled: boolean): Promise<ResponseChain<SearchProviderConfig> | null> =>
  reqResolve(request.post(`/api/pan-crawl/search-providers/${id}/toggle`, { isEnabled })).reqToast({ successMsg: bridgeT(isEnabled ? 'api.panCrawl.enabledOk' : 'api.panCrawl.disabledOk'), errorMsg: bridgeT('api.panCrawl.toggleFail', '切换启用状态失败') })

/** 连通性测试：HTTP 层失败 toast 后 resolve(null)；业务级结果（data.success=false 不可用）由调用方读 getData() 展示 */
export const testSearchProvider = (id: string): Promise<ResponseChain<{ success: boolean; message: string }> | null> =>
  reqResolve(request.post(`/api/pan-crawl/search-providers/${id}/test`)).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.panCrawl.testFail', '发起连通性测试失败'),
  })

export const getDefaultSearchProvider = (): Promise<ResponseChain<SearchProviderConfig | null> | null> =>
  reqResolve(request.get('/api/pan-crawl/search-providers/default')).reqToast({ showSuccess: false, errorMsg: bridgeT('api.panCrawl.defaultProviderFail', '获取默认搜索提供者失败') })