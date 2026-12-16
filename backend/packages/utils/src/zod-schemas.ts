/**
 * Zod Schema 工具
 * 提供通用的 Swagger 参数校验 Schema
 */

import { z } from 'koa-swagger-decorator'
import { normalizePositiveInt } from '@behind/common'

/**
 * 分页查询 Schema（用于 Swagger 参数校验）
 * 自动处理类型转换和默认值
 *
 * ⚠️ 源码实际签名使用 object，文档改为 Record<string, z.ZodTypeAny> 更精确
 *
 * @param extraParams 额外的查询参数定义
 *
 * @example
 * ```typescript
 * paginationQuery({ keyword: z.string().optional() })
 * ```
 */
export function paginationQuery(params?: Record<string, z.ZodTypeAny>) {
  return z.object({
    size: z.coerce
      .number()
      .default(10)
      .transform((val) => normalizePositiveInt(val, 10)),
    page: z.coerce
      .number()
      .default(1)
      .transform((val) => normalizePositiveInt(val, 1)),
    ...params,
  })
}

/**
 * Header 鉴权字段常量
 */
export const headerAuth = 'bladeauth'

/**
 * 构建 header 中的鉴权字段
 * @param headerName Header 名称，默认 'bladeauth'
 */
export function headerParams(headerName = 'bladeauth') {
  return z.object({
    [headerName]: z.string(),
  })
}
