/*
* 公共的查询条件,如有需要再加
* */

import { z } from 'koa-swagger-decorator'
import { normalizePositiveInt } from '@behind/common'

/*
* 构建并返回查询条件
* */
export const paginationQuery = (params?: object) => {
  return z.object({
    // 下面条件都不是必填的,且有默认值；current 与 useSearchTable 的请求字段对齐（optional，未传时兜底走 page）
    size: z.coerce.number().default(20).transform((val) => normalizePositiveInt(val, 20)),
    page: z.coerce.number().default(1).transform((val) => normalizePositiveInt(val, 1)),
    current: z.coerce.number().optional().transform((val) => (val === undefined ? undefined : normalizePositiveInt(val, 1))),
    ...params
  })
}

export const headerAuth = 'bladeauth'

/*
* 构建header中的鉴权字段
* */
export const headerParams = () => z.object({
  [headerAuth]: z.string()
})
