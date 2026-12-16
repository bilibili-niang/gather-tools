import request, { type RequestPagination } from './request'

// ========= 操作日志（旧路径，保留兼容） =========

/** 获取操作日志列表 */
export const $getOperateLogList = (
  params: RequestPagination<{
    scene?: string
    status?: number
  }>
) => {
  return request({
    url: '/null-cornerstone-system/operateLog',
    method: 'get',
    params
  })
}

/** 获取操作日志过滤选项 */
export const $getOperateLogFilterOptions = () => {
  return request<OperateLogFilterItem[]>({
    url: '/null-cornerstone-system/operateLog/getConditionList',
    method: 'get'
  })
}

export type OperateLogFilterItem = {
  key: string
  label: string
  value: any
  children?: OperateLogFilterItem[]
}

// ========= 登录日志（新增） =========

/** 获取登录日志列表 */
export const $getLoginLogList = (params: RequestPagination<{
  userName?: string
  ip?: string
  result?: number
  type?: string
}>) => {
  return request({
    url: '/log/login',
    method: 'get',
    params
  })
}

// ========= 风险告警（新增） =========

/** 获取风险告警列表 */
export const $getRiskAlertList = (params: RequestPagination) => {
  return request({
    url: '/log/risk',
    method: 'get',
    params
  })
}

/** 处理风险告警 */
export const $handleRiskAlert = (id: string) => {
  return request({
    url: `/log/risk/${id}/handle`,
    method: 'put'
  })
}

// ========= 操作日志（新路径） =========

/** 获取操作日志列表（新路径） */
export const $getOperateLogListV2 = (params: RequestPagination<{
  userName?: string
  module?: string
  method?: string
  url?: string
  status?: number
  startTime?: string
  endTime?: string
}>) => {
  return request({
    url: '/log/operate/list',
    method: 'get',
    params
  })
}

/** 获取操作日志详情 */
export const $getOperateLogDetail = (id: string) => {
  return request({
    url: `/log/operate/detail/${id}`,
    method: 'get'
  })
}
