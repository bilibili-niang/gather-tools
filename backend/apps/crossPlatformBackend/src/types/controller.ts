/**
 * Controller 层通用类型定义
 */

import { Context } from 'koa'
import { ResponseCode } from '@behind/utils'
import { ctxBody } from '@/utils'

/**
 * 扩展的 Koa Context 类型
 * 包含 parsed 属性（由 koa-swagger-decorator 提供）
 */
export interface ExtendedContext extends Context {
  parsed?: {
    body?: unknown
    query?: Record<string, unknown>
  }
}

/**
 * 通用分页查询参数
 */
export interface PaginationQuery {
  current?: number
  page?: number
  size?: number
  keyword?: string
}

/**
 * 通用 ID 参数
 */
export interface IdParams {
  id?: string
}

/**
 * 通用 ID 查询
 */
export interface IdQuery {
  id?: string
}

/**
 * 通用操作结果
 */
export interface OperationResult {
  success: boolean
  msg: string
  data?: unknown
}

/**
 * 错误处理类型
 */
export type ErrorType = Error | unknown

/**
 * 获取错误消息
 * @param error 错误对象
 * @returns 错误消息字符串
 */
export function getErrorMessage(error: ErrorType): string {
  if (error instanceof Error) {
    return error.message
  }
  return String(error)
}

/**
 * 获取业务错误码（BusinessError 等携带 code 的错误透传,其余归 INTERNAL_ERROR）
 * 与 getErrorMessage 搭配使用,统一 Controller 的 catch 块错误body构造
 */
export function getErrorCode(error: ErrorType): number {
  const code = (error as { code?: unknown })?.code
  return typeof code === 'number' ? code : 500
}

/**
 * controller 处理器包装（总案 P4）：统一 catch 样板收敛。
 *
 * 消灭每个 handler 末尾重复的 try { ... } catch { ctxBody(success:false...) } 三行样板——
 * 全库现存 280 处该样板；存量不强推一次清零，**新 controller 必须用本工具**。
 *
 * 成功路径：handler 返回值经 `toBody`（默认原样透传）构造 success:true 信封；
 * 失败路径：BusinessError 等 code 携带错误经 getErrorCode/getErrorMessage 透传业务码，
 * 其余归 500，failMsg 作兜底文案。
 *
 * @example
 * ```ts
 * list(ctx) {
 *   return withController(ctx, async () => {
 *     return service.list(...)
 *   }, { msg: '获取列表成功', failMsg: '获取列表失败' })
 * }
 * ```
 */
export function withController<T>(
  ctx: Context,
  handler: () => Promise<T>,
  opts: { msg: string; failMsg: string; ok?: (data: T) => Record<string, unknown> } = { msg: '操作成功', failMsg: '操作失败' }
): Promise<void> {
  return handler()
    .then((data) => {
      const payload = opts.ok ? opts.ok(data) : { data }
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: opts.msg, ...payload })
    })
    .catch((e: ErrorType) => {
      ctx.body = ctxBody({
        success: false,
        code: getErrorCode(e),
        msg: getErrorMessage(e) || opts.failMsg,
        data: null
      })
    })
}
