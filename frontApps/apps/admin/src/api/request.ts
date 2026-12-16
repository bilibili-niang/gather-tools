/* eslint-disable */
import axios, { AxiosError, type AxiosInstance } from 'axios'
import { openLoginModal, waitForLogin } from '@/composables/authFlow'
// 响应信封真源自 2026-11-19 迁入 @zandian/contracts（P0 拆除虚假契约批次）：
// PaginationData 已砍 MyBatis 冗余字段（countId/maxLimit/optimizeCountSql/searchCount/orders
// 后端运行时从不返回），此处 re-export 维持既有 import 路径零改动
import type { PaginationData, ResponseData, RequestPagination } from '@zandian/contracts'

export type { PaginationData, ResponseData, RequestPagination }

export type ResponseBody<D> = Promise<ResponseData<D>>

export type ResponsePaginationData<Record> = ResponseBody<PaginationData<Record>>

declare module 'axios' {
  export interface AxiosRequestConfig {
    /** 不要求登录 */
    ignoreLogin?: boolean
    /** 不携带 JWT Token */
    noToken?: boolean
    /** 静默处理 401，不弹登录框（用于启动时验证 token 等场景） */
    silent401?: boolean
  }
}

export const getAuthHeaders = () => {
  const raw = localStorage.getItem('Blade-Auth') || ''
  const bearer = /^Bearer\s+/i.test(raw) ? raw : ''
  const pure = raw.replace(/^Bearer\s+/i, '') || ''
  return {
    Authorization: bearer || localStorage.getItem('Authorization') || '',
    'Blade-Auth': pure || null
  }
}

// 覆盖 AxiosResponse 默认类型
declare module 'axios' {
  interface AxiosInstance extends Axios {
    // 自定义
    <T = any, R = ResponseData<T>, D = any>(config: AxiosRequestConfig<D>): Promise<R>

    <T = any, R = ResponseData<T>, D = any>(url: string, config?: AxiosRequestConfig<D>): Promise<R>

    // 默认
    // <T = any, R = AxiosResponse<T>, D = any>(config: AxiosRequestConfig<D>): Promise<R>
    // <T = any, R = AxiosResponse<T>, D = any>(url: string, config?: AxiosRequestConfig<D>): Promise<R>
    defaults: Omit<AxiosDefaults, 'headers'> & {
      headers: HeadersDefaults & {
        [key: string]: AxiosHeaderValue
      }
    }
  }
}

const request: AxiosInstance = axios.create({
  // 通过 any 规避类型报错，保持 Vite 环境变量读取
  // 优先使用 VITE_APP_BASE_API；否则 VITE_APP_REQUEST_BASE_URL；
  // 再否则 VITE_APP_PROXY_TARGET（仅在 development 下作兜底，避免生产构建误用本地 dev 地址）；
  // 最后回退为空串（请求走同源）
  baseURL:
    (import.meta as any).env?.VITE_APP_BASE_API ||
    (import.meta as any).env?.VITE_APP_REQUEST_BASE_URL ||
    ((import.meta as any).env?.MODE === 'development'
      ? (import.meta as any).env?.VITE_APP_PROXY_TARGET
      : '') ||
    '',
  timeout: 30000, // 请求超时时间
  headers: {
    ...getAuthHeaders()
  }
})

/** 幂等请求网络瞬断自动重试（.docs/12-09/网络瞬断加固方案.md，2026-12-09）
 *  与 packages/core/src/api/request.ts 同口径增补（AGENTS §17.7 三配置同口径）：
 *  仅 GET/HEAD、仅网络层失败（无响应：连接重置/超时）与网关 502/503/504
 *  （Cloudflare Tunnel 在后端重启窗口的瞬断），最多重试 2 次（退避 300ms/600ms）。
 *  POST 等非幂等方法绝不重试。重试耗尽后由 reqResolve 映射友好文案。 */
const NETWORK_RETRY_MAX = 2
const NETWORK_RETRY_BACKOFF_MS = [300, 600] as const
const NETWORK_RETRY_GATEWAY_STATUSES = [502, 503, 504] as const

const shouldRetryNetworkFailure = (error: AxiosError & { config?: any }): boolean => {
  const config = error.config
  if (!config) return false
  const retried: number = config.__networkRetried ?? 0
  if (retried >= NETWORK_RETRY_MAX) return false
  const method = String(config.method ?? 'get').toLowerCase()
  if (method !== 'get' && method !== 'head') return false
  if (axios.isCancel(error)) return false
  // 无响应 = 连接重置/DNS/超时等网络层瞬断；有响应时只放过网关 5xx
  if (!error.response) return true
  return (NETWORK_RETRY_GATEWAY_STATUSES as readonly number[]).includes(error.response.status)
}

const err = async (error: AxiosError & { config?: any }) => {
  const status = error.response?.status
  const originalConfig = error.config || ({} as any)
  if (status === 401) {
    // silent401：静默处理 401，不弹登录框（用于启动时验证 token 等场景）
    if (!originalConfig.silent401) {
      // 触发全局登录弹窗
      openLoginModal()
      try {
        // 等待登录完成
        await waitForLogin()
        // 避免无限重试，只重试一次
        if (!originalConfig.__retried401) {
          originalConfig.__retried401 = true
          // 重新附加最新头信息
          Object.assign(originalConfig.headers ??= {}, getAuthHeaders())
          return request(originalConfig)
        }
      } catch {}
    }
  }
  if (shouldRetryNetworkFailure(error)) {
    const config = originalConfig as any
    config.__networkRetried = (config.__networkRetried ?? 0) + 1
    await new Promise((resolve) => setTimeout(resolve, NETWORK_RETRY_BACKOFF_MS[config.__networkRetried - 1]))
    return request(config)
  }
  return Promise.reject(error)
}

/**
 * @description 请求发起前的拦截器
 * @returns {AxiosRequestConfig} config
 */
request.interceptors.request.use(async (config: any) => {
  Object.assign(config.headers, getAuthHeaders())

  if (!config.noToken) {
    const raw = localStorage.getItem('Blade-Auth') || ''
    const bearer = /^Bearer\s+/i.test(raw) ? raw : `Bearer ${raw}`
    const pure = raw.replace(/^Bearer\s+/i, '')
    config.headers['Authorization'] = bearer
    config.headers['Blade-Auth'] = pure
  } else {
    config.headers['Blade-Auth'] = null
    delete config.headers['Blade-Auth']
    delete config.headers['Authorization']
  }

  return config
})

/**
 * @description 响应收到后的拦截器
 * @returns {AxiosResponse} payload
 */
request.interceptors.response.use(async (response: any) => {
  // 滑动续期（2026-10-05）：后端对过半衰期的有效令牌下发 X-Renewed-Token——
  // 静默持久化，活跃用户不再因 48h 硬过期被迫重登（下次请求自动携带新令牌）
  const renewed = response?.headers?.['x-renewed-token']
  if (renewed) {
    localStorage.setItem('Blade-Auth', String(renewed).replace(/^Bearer\s+/i, ''))
  }
  return Promise.resolve(response.data)
}, err)

export default request
