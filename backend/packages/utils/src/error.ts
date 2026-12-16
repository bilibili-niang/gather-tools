/**
 * 统一错误处理工具
 * 提供框架无关的错误格式化和业务错误类
 */

/**
 * Zod Issue 结构
 */
export interface ZodIssue {
  message: string
  path: (string | number)[]
  code?: string
}

/**
 * 格式化后的错误结构
 */
export interface FormattedError {
  message: string
  issues: ZodIssue[]
  detail: Record<string, unknown>
}

/**
 * 错误对象类型
 */
export type ErrorInput = Error | Record<string, unknown> | unknown

/**
 * 统一错误格式化
 * 兼容 Zod/koa-swagger-decorator 的错误结构（issues 或 errors）
 * 纯函数，无外部依赖，直接复用
 */
export const formatError = (err: ErrorInput): FormattedError => {
  try {
    const errorObj = err as Record<string, unknown>
    const issues: ZodIssue[] = Array.isArray(errorObj?.issues)
      ? (errorObj.issues as ZodIssue[])
      : Array.isArray(errorObj?.errors)
        ? (errorObj.errors as ZodIssue[])
        : []

    if (issues.length > 0) {
      const first = issues[0] || ({} as ZodIssue)
      const message = first?.message || '参数校验失败'
      const path = first?.path || []
      const code = first?.code
      return {
        message,
        issues,
        detail: { path, code },
      }
    }

    // 非校验错误，尽量保留原始信息
    const message = (errorObj?.message as string) || '服务器内部错误'
    return { message, issues: [], detail: { name: errorObj?.name } }
  } catch (_) {
    return { message: '服务器内部错误', issues: [], detail: {} }
  }
}

/**
 * 统一响应码枚举
 * 所有 controller / middleware 的 ctxBody code 参数必须从此枚举取值，禁止魔法数字
 */
export enum ResponseCode {
  // 成功
  OK = 200,

  // 客户端错误
  BAD_REQUEST = 400,
  UNAUTHORIZED = 401,
  FORBIDDEN = 403,
  NOT_FOUND = 404,
  CONFLICT = 409,
  PAYLOAD_TOO_LARGE = 413,
  UNSUPPORTED_MEDIA_TYPE = 415,
  TOO_MANY_REQUESTS = 429,

  // 服务端错误
  INTERNAL_ERROR = 500,
  SERVICE_UNAVAILABLE = 503,

  // SEO 业务码
  SEO_SUCCESS = 0,
  SEO_PUSH_ERROR = 50001,
  SEO_AUTH_CONFIG_MISSING = 50002,
  SEO_AUTH_FORBIDDEN = 40302,
}

/** @deprecated 用 ResponseCode */
export const ErrorCode = ResponseCode

/**
 * 业务错误类
 * 纯类，不依赖任何框架
 */
export class BusinessError extends Error {
  public code: number
  public data?: unknown

  constructor(message: string, code: number = ResponseCode.BAD_REQUEST, data?: unknown) {
    super(message)
    this.name = 'BusinessError'
    this.code = code
    this.data = data
  }

  /** code 的语义别名（总案 P4 收编：AiQuiz 侧历史消费方读 statusCode，统一家族后双读兼容） */
  public get statusCode(): number {
    return this.code
  }
}

/** 限频业务错误（HTTP 429 语义，总案 P4 自 crossPlatformBackend/AiQuiz 收编） */
export class BusinessRateError extends BusinessError {
  constructor(message: string) {
    super(message, ResponseCode.TOO_MANY_REQUESTS)
    this.name = 'BusinessRateError'
  }
}
