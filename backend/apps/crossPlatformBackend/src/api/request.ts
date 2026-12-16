/* eslint-disable */
import axios, { AxiosError, type AxiosInstance, type InternalAxiosRequestConfig, type AxiosResponse } from 'axios'

export type ResponseBody<D> = Promise<ResponseData<D>>
export type ResponseData<D> = {
  code: number
  success: boolean
  data: D
  msg: string
}
// 分页净版契约（2026-11-19 P0 拆虚假契约：原 MyBatis 10 字段冗余版已砍，
// 与 @zandian/contracts response.ts 对齐——后端运行时只返回这 5 个字段）
export type PaginationData<Record> = {
  records: Record[]
  total: number
  current: number
  size: number
  pages?: number
}
export type ResponsePaginationData<Record> = ResponseBody<PaginationData<Record>>
export const getAuthHeaders = () => {
  return {}
}
const request: AxiosInstance = axios.create({
  baseURL: '',
  timeout: 30000, // 请求超时时间
})
const err = (error: AxiosError) => {
  return Promise.reject(error)
}
/**
 * @description 请求发起前的拦截器
 * @returns {AxiosRequestConfig} config
 */
request.interceptors.request.use(async (config: InternalAxiosRequestConfig) => {
  Object.assign(config.headers || {}, getAuthHeaders())
  return config
})
/**
 * @description 响应收到后的拦截器
 * @returns {AxiosResponse} payload
 */
request.interceptors.response.use(async (response: AxiosResponse) => {
  return Promise.resolve(response.data)
}, err)
export {
  request
}
