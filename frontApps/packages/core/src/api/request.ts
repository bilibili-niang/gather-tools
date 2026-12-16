/* eslint-disable */
import axios, { AxiosError, type AxiosInstance } from 'axios'
import useLogin from '../hooks/useLogin'
// 响应信封真源自 2026-11-19 迁入 @zandian/contracts（P0 拆除虚假契约批次）：
// PaginationData 已砍 MyBatis 冗余字段（后端运行时从不返回），此处 re-export 维持既有
// import 路径零改动。contracts 经 frontApps/packages/config 的 link 依赖进入类型解析。
import type { PaginationData, ResponseData, RequestPagination } from '@zandian/contracts'

export type { PaginationData, ResponseData, RequestPagination }

export type ResponseBody<D> = Promise<ResponseData<D>>

export type ResponsePaginationData<Record> = ResponseBody<PaginationData<Record>>

declare module 'axios' {
  export interface AxiosRequestConfig {
    /** 不要求登录（不触发登录弹窗）——三配置与 apps/admin/src/api/request.ts 同名增补同口径（AGENTS §17.7），
     *  此前本文件漏声明 ignoreLogin，core 自有调用方（如 api/resume 的免登录端点）独立 typecheck 必报 TS2769 */
    ignoreLogin?: boolean
    /** 不携带 Blade-Auth Token */
    noToken?: boolean
    /** 静默处理 401，不弹登录框、不重定向（用于启动时验证 token 等场景） */
    silent401?: boolean
  }
}

export const getAuthHeaders = () => {
  const raw = localStorage.getItem('Blade-Auth') || ''
  const bearer = /^Bearer\s+/i.test(raw) ? raw : raw ? `Bearer ${raw}` : ''
  const pure = raw.replace(/^Bearer\s+/i, '') || ''
  return {
    Authorization: bearer || localStorage.getItem('Authorization') || 'Basic c3U6c3Vfc2VjcmV0',
    'Blade-Auth': bearer || null // 修改：Blade-Auth 也使用 Bearer 格式，与后端保持一致
  }
}

// 覆盖 AxiosResponse 默认类型
declare module 'axios' {
  interface AxiosInstance extends Axios {
    // <T = any, R = AxiosResponse<T>, D = any>(url: string, config?: AxiosRequestConfig<D>): Promise<R>
    defaults: Omit<AxiosDefaults, 'headers'> & {
      headers: HeadersDefaults & {
        [key: string]: AxiosHeaderValue
      }
    }

    // 自定义
    <T = any, R = ResponseData<T>, D = any>(config: AxiosRequestConfig<D>): Promise<R>

    // 默认
    // <T = any, R = AxiosResponse<T>, D = any>(config: AxiosRequestConfig<D>): Promise<R>

    <T = any, R = ResponseData<T>, D = any>(url: string, config?: AxiosRequestConfig<D>): Promise<R>
  }
}

const request: AxiosInstance = axios.create({
  // 构建后不再有 devServer 代理，使用环境变量作为基础地址
  baseURL:
    (import.meta as any).env?.VITE_APP_BASE_API ||
    (import.meta as any).env?.VITE_APP_REQUEST_BASE_URL ||
    '',
  timeout: 30000, // 请求超时时间
  headers: {
    ...getAuthHeaders()
  }
})

// // 自定义请求函数
// // @ts-ignore
// const customRequest = async <T extends Promise<any> = ResponseBody<any>>(config: AxiosRequestConfig): T => {
//   try {
//     // 这里的 await request(config) 请确保是你项目中正确的请求函数调用
//     return (await request(config)) as T
//   } catch (error) {
//     // 处理错误
//     throw error
//   }
// }

/** 幂等请求网络瞬断自动重试（.docs/12-09/网络瞬断加固方案.md，2026-12-09）
 *  与 apps/admin/src/api/request.ts 同口径增补（AGENTS §17.7 三配置同口径）：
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
  if (error.response?.status === 401) {
    // silent401：静默处理 401，不弹登录框（用于启动时验证 token 等场景）
    if (!error.config?.silent401) {
      // 拦截登录：清登录态并打开应用注册的登录入口（admin 为登录弹窗），不再做路由跳转
      useLogin()
    }
  }
  if (shouldRetryNetworkFailure(error)) {
    const config = error.config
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
  Object.assign(config.headers ??= {}, getAuthHeaders())
  if (config?.noBladeAuth === true) {
    delete config.headers['Authorization']
  }

  if (config?.noToken === true) {
    delete config.headers['Blade-Auth']
  } else {
    const raw = localStorage.getItem('Blade-Auth') || ''
    const bearer = /^Bearer\s+/i.test(raw) ? raw : raw ? `Bearer ${raw}` : ''
    // const pure = raw.replace(/^Bearer\s+/i, '')
    config.headers['Authorization'] = bearer || config.headers['Authorization']
    // 统一使用 Bearer 格式
    config.headers['Blade-Auth'] = bearer || config.headers['Blade-Auth']
  }

  return config
})

/**
 * @description 响应收到后的拦截器
 * @returns {AxiosResponse} payload
 */
request.interceptors.response.use(async (response: any) => {
  return Promise.resolve(response.data)
}, err)

export default request
