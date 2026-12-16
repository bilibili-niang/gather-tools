// datetime - 从 @behind/common
export { formatDateTime, formatDate } from '@behind/common'

// error - 从 @behind/utils
export { formatError, FormattedError, ZodIssue, ErrorInput, ErrorCode, ResponseCode, BusinessError } from '@behind/utils'

// response - 从 @behind/utils + 保留 ctxBody 兼容
export { successResponse, errorResponse, paginationResponse, BaseResponse, SuccessResponse, ErrorResponse } from '@behind/utils'
import { successResponse, errorResponse } from '@behind/utils'
export const ctxBody = (body: any) => {
  if (body.success === false) {
    return errorResponse(body.msg || '操作失败', body.code ?? 500, body.data ?? null)
  }
  return successResponse(body.data ?? null, body.msg, body.code)
}

// jwt - 从 @behind/utils
export { jwtEncryption, jwtDecryption, jwtDecrypt as jwtDecrypt, JwtPayload } from '@behind/utils'

// auth - Koa Context 适配版本（Koa getHeader 函数封装）
import { getTokenFromHeader as _getTokenFromHeader, getCurrentUserId as _getCurrentUserId } from '@behind/utils'
import type { Context } from 'koa'

export interface ContextWithDecode extends Context {
  decode?: { id?: string | number } | string
}

export const getTokenFromHeader = (ctx: Context): string | null => {
  return _getTokenFromHeader((key: string) => ctx.get(key))
}

export const getCurrentUserId = (ctx: Context): string | null => {
  return _getCurrentUserId({
    decode: (ctx as ContextWithDecode).decode,
    get: (key: string) => ctx.get(key)
  })
}
