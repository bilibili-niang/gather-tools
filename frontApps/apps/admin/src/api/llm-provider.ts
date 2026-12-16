/**
 * LLM Provider API 客户端
 *
 * AI 供应商配置管理接口（后端 cron_config 单一数据源，env 仅首次播种）
 */

import { bridgeT, reqResolve } from '@pkg/utils'
import type { ResponseChain } from '@pkg/utils'
import request from '@/api/request'
import type { ResponsePaginationData } from '@/api/request'

export interface LlmProviderConfig {
  id: string
  name: string
  /** llmClient 适配器标识符（stepfun/glm/litellm/m3），内置不可改 */
  adapter: string
  /** 脱敏后为 '******'；提交回 ****** 时后端保留原值 */
  apiKey: string
  isEnabled: boolean
  isDefault: boolean
  isBuiltIn: boolean
}

export interface UpdateLlmProviderParams {
  name?: string
  apiKey?: string
  isEnabled?: boolean
  isDefault?: boolean
}

export const listLlmProviders = (): Promise<ResponseChain<LlmProviderConfig[]> | null> =>
  reqResolve(request.get('/api/llm/providers')).reqToast({ showSuccess: false, errorMsg: bridgeT('api.aiProvider.listFail', '获取 AI 供应商列表失败') })

export const getDefaultLlmProvider = (): Promise<ResponseChain<LlmProviderConfig | null> | null> =>
  reqResolve(request.get('/api/llm/providers/default')).reqToast({ showSuccess: false, errorMsg: bridgeT('api.aiProvider.defaultFail', '获取默认 AI 供应商失败') })

/** 表单弹窗专用（useCrud 场景）：不挂 reqToast——失败 reject 冒泡由 useCrud 统一弹错（弹窗保持打开），
 * 成功提示由调用方 envelope.msg 承担，避免 api 层与 useCrud 内置提示双弹 */
export const updateLlmProviderSilent = (id: string, data: UpdateLlmProviderParams): Promise<ResponseChain<LlmProviderConfig>> =>
  reqResolve(request.put(`/api/llm/providers/${id}`, data))

export const setDefaultLlmProvider = (id: string): Promise<ResponseChain<null> | null> =>
  reqResolve(request.post(`/api/llm/providers/${id}/set-default`)).reqToast({ successMsg: bridgeT('api.aiProvider.setDefaultOk', '设置默认 AI 供应商成功'), errorMsg: bridgeT('api.aiProvider.setDefaultFail', '设置默认 AI 供应商失败') })

export const toggleLlmProvider = (id: string, isEnabled: boolean): Promise<ResponseChain<LlmProviderConfig> | null> =>
  reqResolve(request.post(`/api/llm/providers/${id}/toggle`, { isEnabled })).reqToast({ successMsg: bridgeT(isEnabled ? 'api.aiProvider.enabledOk' : 'api.aiProvider.disabledOk'), errorMsg: bridgeT('api.panCrawl.toggleFail', '切换启用状态失败') })

/** 连通性测试：HTTP 层失败 toast 后 resolve(null)；业务级结果（data.success=false 不可用）由调用方读 getData() 展示 */
export const testLlmProvider = (id: string): Promise<ResponseChain<{ success: boolean; message: string }> | null> =>
  reqResolve(request.post(`/api/llm/providers/${id}/test`)).reqToast({ showSuccess: false, errorMsg: bridgeT('api.panCrawl.testFail', '发起连通性测试失败') })

/** 各通道默认模型（与 llmClient ADAPTERS 注册表人工同步，仅卡片展示用） */
export const LLM_ADAPTER_MODEL: Record<string, string> = {
  stepfun: 'step-3.7-flash',
  glm: 'glm-4.6',
  litellm: 'MiniMax-M3（随网关配置）',
  m3: 'MiniMax-M3（锁定）'
}
