import { z } from 'koa-swagger-decorator'

/*
* 构建通用的返回
* @params {params} 这里面一般是只用来控制data的包裹值的状态
* */
export const commonResponse = (params?: object) => {
  return z.object({
    code: z.number(),
    success: z.boolean(),
    msg: z.string(),
    ...{
      data: z.object({}),
      ...params
    }
  })
}

/*
* 分页 data 的 zod schema 工厂（Swagger 文档用，与 BaseRepository 分页返回结构对齐）
* 替代各 controller 手写的 z.object({ records, total, current, size[, pages] }) 重复体
* @param itemSchema records 元素 schema，默认 z.any()
* @param withPages 是否含 pages 字段（BaseRepository.paginate 有、并行分页手拼常无——
*                  响应运行时多一个字段不影响 zod 宽松解析，按接口实际有无选）
*/
export const paginationData = (itemSchema: z.ZodTypeAny = z.any(), withPages = false) => {
  return z.object({
    records: z.array(itemSchema),
    total: z.number(),
    current: z.number(),
    size: z.number(),
    ...(withPages ? { pages: z.number() } : {})
  })
}