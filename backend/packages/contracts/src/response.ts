/**
 * 响应信封契约（前后端单一真源）
 *
 * 背景（2026-11-19 拆除虚假契约批次 P0，方案：.docs/11-19/admin前后端架构深度分析与解耦抽离总案.md §2.4）：
 * 此前 admin/core/mini-app 三份前端 request.ts 各自维护一份含 MyBatis-Plus 冗余字段
 * （countId/maxLimit/optimizeCountSql/orders/searchCount）的 PaginationData，而后端运行时
 * 只返回 {records,total,current,size,pages} 5 字段——文档/类型与实际行为直接矛盾。
 * 本文件确立 5 字段净版为全局唯一真源。
 *
 * 纪律：本包只放纯类型与纯函数（不引运行时依赖）。信封字段集由
 * constants-enum-parity 测试守卫（防冗余字段回潮）。
 */

/** 通用响应信封（AGENTS §8.3：{ code, success, msg, data }） */
export interface ResponseData<D = unknown> {
  code: number
  success: boolean
  data: D
  msg: string
}

/**
 * 分页数据净版契约（后端 paginationData 工厂实返结构，5 字段）。
 *
 * pages 可选：后端工厂恒产 pages，但部分手写返回点只有 4 字段——
 * 前端类型放 optional 兜底，禁止再加 countId/maxLimit/optimizeCountSql/searchCount/orders。
 */
export interface PaginationData<RecordT = unknown> {
  /** 当前页记录 */
  records: RecordT[]
  /** 总条数 */
  total: number
  /** 当前页码（1 开始） */
  current: number
  /** 每页条数 */
  size: number
  /** 总页数（部分返回点缺省） */
  pages?: number
}

/** 列表接口响应 = 信封 + 分页 data 的便捷别名 */
export type ResponsePaginationData<RecordT = unknown> = Promise<ResponseData<PaginationData<RecordT>>>

/**
 * 请求侧分页参数（current/size + 各接口自有筛选字段 T）。
 * T 默认 {}（empty object type）：结构上兼容任意额外筛选字段——这是旧三份
 * request.ts 的既有签名，Partial<RequestPagination> 派生大量接口参数类型，
 * 收紧成 Record<string, never> 会全仓爆 TS2411（index signature 冲突）。
 */
export type RequestPagination<T = {}> = {
  /** 当前页码, 1 开始 */
  current: number
  /** 一页数量 */
  size: number
} & T
