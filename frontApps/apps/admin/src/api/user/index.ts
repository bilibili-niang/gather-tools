// 与全仓其余模块统一使用 @/api/request 实例（带滑动续期 / 401 重试），
// 不再使用 @pkg/core 的 request（无续期、401 不重试且 getAuthHeaders 硬编码 Basic 兜底）
import request from '@/api/request'
import type { LoginParams, LoginResult } from '@zandian/contracts'

export type { LoginParams }

// 登录响应真源自 2026-11-19 迁入 contracts auth.ts（P2 批次）：
// LoginResult = token/userInfo/roles/needChangePassword 四字段——
// 原 3 字段手写版漏 roles/needChangePassword，导致 md5 老密码强制改密链路断链
export type LoginResponse = LoginResult

// 登录
export const $login = (data: LoginParams) => {
  return request<LoginResponse>({
    method: 'post',
    url: '/api/user/login',
    data,
    // 登录前没有 token，不要带 Blade-Auth
    noToken: true,
  })
}

// 自行修改密码（需验证旧密码；PUT /api/user/change-password，jwtMust）
// needChangePassword 断链修复配套（2026-11-19 P2）：md5 老密码用户登录后强制改密走这里
export interface ChangeOwnPasswordParams {
  oldPassword: string
  newPassword: string
}

export const $changeOwnPassword = (data: ChangeOwnPasswordParams) => {
  return request<null>({
    method: 'put',
    url: '/api/user/change-password',
    data,
  })
}

// 注册
export interface RegisterParams {
  userName: string
  email: string
  password: string
}

export interface RegisterResponse {
  id: string | number
  userName: string
  email: string
}

export const $register = (data: RegisterParams) => {
  return request<RegisterResponse>({
    method: 'post',
    url: '/api/user/register',
    data,
    noToken: true,
  })
}

