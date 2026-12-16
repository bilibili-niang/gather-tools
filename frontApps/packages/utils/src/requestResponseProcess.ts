/**
 * 请求响应处理工具
 * 统一处理 API 响应，支持链式调用和自动 toast 提示
 *
 * 成败判定语义：后端 success=true 即成功（data 允许为 null，如删除类/无返回体接口）；
 * 仅 error 存在或 success===false 才判失败，不再以 data 非空作为成功依据
 */

import { bridgeT } from './i18nBridge'

// 注意:为避免与 @pkg/ui 形成 ESM 循环依赖,这里改为函数内 dynamic import,
// 模块加载时不再触发反向依赖
const getMessage = () => import('@pkg/ui').then((m) => m.message)

/**
 * 判定网络层/网关层瞬断（.docs/12-09/网络瞬断加固方案.md）：
 * 无响应（连接重置/DNS/超时，axios 原文 "Network Error"/"timeout of..."）
 * 或 5xx 且响应体不含业务 msg（Cloudflare Tunnel 在后端重启窗口的网关瞬断）。
 * 这类原文不暴露给用户，统一映射「网络开小差了，请稍后重试」。
 */
function isNetworkLevelError(err: any): boolean {
  // AxiosError 兼容 axios 0.x（isAxiosError）与 1.x（name=AxiosError）两种标记
  const isAxiosError = Boolean(err?.isAxiosError) || err?.name === 'AxiosError'
  if (!isAxiosError || err?.__CANCEL__) return false
  // 无响应 = 网络层瞬断（含超时 ECONNABORTED）
  if (!err.response) return true
  // 5xx 且响应体没有可用业务 msg（网关错误页/纯文本）视为瞬断；带业务 msg 的走通用分支
  return err.response.status >= 500 && !getResponseMsg(err.response)
}

/** 从响应体信封取业务 msg（后端 JSON 错误体），取不到返回空串 */
function getResponseMsg(response: any): string {
  const data = response?.data
  if (!data || typeof data !== 'object') return ''
  return String(data.error || data.message || data.msg || data.Message || '')
}

/**
 * API 响应基础格式
 */
export interface ApiResponse<T = any> {
  success: boolean
  data?: T
  message?: string
  error?: string
  msg?: string
}

/**
 * reqResolve 配置选项
 */
export interface ReqResolveOptions {
  /** 成功提示信息（传入空字符串表示不显示成功提示） */
  successMsg?: string
  /** 失败提示信息 */
  errorMsg?: string
  /** 是否显示成功提示，默认 true */
  showSuccess?: boolean
}

/**
 * 获取错误信息
 */
function getErrorMessage(res: any): string {
  if (!res) return '未知错误'
  return res.error || res.message || res.msg || res.Message || '请求失败'
}

/**
 * 判断 API 是否成功
 */
function isApiSuccess(res: any): boolean {
  return res && res.success === true
}

/**
 * 链式调用包装器
 * 支持 .get()、.ok()、.fail() 方法
 */
export class ResponseChain<T = any> {
  private data: T | null = null
  private error: Error | null = null
  /** 后端契约层的 success 标志；未传入（如直接 new）时为 undefined，不参与失败判定 */
  private success?: boolean

  constructor(data: T | null, error?: Error, success?: boolean) {
    this.data = data
    if (error) {
      this.error = error
    }
    if (success !== undefined) {
      this.success = success
    }
  }

  /**
   * 获取嵌套字段值
   * @param path 字段路径，如 'data.user.name'
   * @param defaultValue 默认值（当字段不存在时返回）
   */
  get<R = any>(path: string, defaultValue: R): R {
    if (this.error || this.data === null) {
      return defaultValue
    }

    const keys = path.split('.')
    let current: any = this.data

    for (const key of keys) {
      if (current === null || current === undefined) {
        return defaultValue
      }
      current = current[key]
    }

    return current !== null && current !== undefined ? current : defaultValue
  }

  /**
   * 获取原始响应数据
   */
  getData(): T | null {
    return this.data
  }

  /**
   * 获取错误信息
   */
  getError(): Error | null {
    return this.error
  }

  /**
   * 判断请求是否成功
   *
   * 失败语义：仅当存在 error、或后端显式 success === false 时才判失败；
   * data 为 null（success=true 且删除类/无返回体接口的正常响应）不影响成功判定
   */
  isSuccess(): boolean {
    return this.error === null && this.success !== false
  }

  /**
   * 处理成功情况
   * @param callback 成功时的回调函数；data 可能为 null（success=true 且后端无返回体的场景，调用方按契约处理）
   */
  ok<R = any>(callback: (data: T) => R): R | undefined {
    if (this.isSuccess()) {
      return callback(this.data as T)
    }
    return undefined
  }

  /**
   * 处理失败情况
   * @param callback 失败时的回调函数
   */
  fail<R = any>(callback: (error: Error) => R): R | undefined {
    if (this.error) {
      return callback(this.error)
    }
    return undefined
  }
}

/**
 * reqResolve 函数重载类型
 */
export interface ReqResolveResult<T> extends Promise<ResponseChain<T>> {
  reqToast(options?: ReqResolveOptions): Promise<ResponseChain<T> | null>
}

/**
 * 包装 API Promise，统一处理响应并添加链式方法
 *
 * @example
 * // 基础用法（裸 reqResolve：失败时 reject，调用方需自行 catch 或依赖全局错误处理）
 * const res = await reqResolve(getUserListApi())
 * if (res.isSuccess()) {
 *   const users = res.getData()
 * }
 *
 * @example
 * // 挂 reqToast（失败时自动 toast 后端 msg 并 resolve 为 null）
 * reqResolve(updateUserApi(id, data))
 *   .reqToast({ successMsg: '更新成功' })
 *   .then(res => {
 *     if (res?.isSuccess()) refreshList()
 *   })
 *
 * @param apiPromise API 请求的 Promise（axios 实例返回的任意 Promise；
 * 传入 admin request.ts 未增强 .get/.post 签名返回的 AxiosResponse 类型也能接受——
 * 精确类型由调用处的返回标注 ReqResolveResult<T> / ResponseChain<T> 保证）
 */
export function reqResolve<T = any>(apiPromise: Promise<any>): ReqResolveResult<T> {
  const promise = new Promise<ResponseChain<T>>((resolve, reject) => {
    apiPromise
      .then((res: ApiResponse<T>) => {
        if (isApiSuccess(res)) {
          // success=true 即成功：data 允许为 null（删除类/无返回体接口），success 标志透传给 chain
          resolve(new ResponseChain<T>(res.data ?? null, undefined, res.success))
        } else {
          const errorMessage = getErrorMessage(res)
          reject(new Error(errorMessage))
        }
      })
      .catch((err: any) => {
        // 网络层/网关层瞬断：不暴露 axios 原文（"Network Error"/"timeout of..."），
        // 统一映射友好文案并打 isNetworkError 标记，调用方可据此识别瞬断
        if (isNetworkLevelError(err)) {
          const networkError = new Error(bridgeT('core.networkError', '网络开小差了，请稍后重试'))
          ;(networkError as any).isNetworkError = true
          reject(networkError)
          return
        }
        const errorMessage = getErrorMessage(err)
        reject(new Error(errorMessage))
      })
  }) as ReqResolveResult<T>

  // 添加 reqToast 方法
  ;(promise as any).reqToast = function (options: ReqResolveOptions = {}) {
    const { successMsg = '操作成功', errorMsg = '操作失败', showSuccess = true } = options

    return promise
      .then(async (chain) => {
        if (showSuccess && successMsg !== '') {
          const message = await getMessage()
          message.success(successMsg)
        }
        return chain
      })
      .catch(async (err: any) => {
        // 网络层/网关层瞬断：reqResolve 已映射友好文案并打标记，
        // 此处兜底确保 toast 不出现 axios 英文原文（"Network Error"/"timeout of..."）
        const msg = err?.isNetworkError
          ? bridgeT('core.networkError', '网络开小差了，请稍后重试')
          : err?.message || getErrorMessage(err) || errorMsg
        const message = await getMessage()
        message.error(msg)
        return null as any
      }) as Promise<ResponseChain<T> | null>
  }

  return promise as ReqResolveResult<T>
}
