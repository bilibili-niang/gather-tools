/**
 * GitHub 绑定 API
 *
 * 账号安全绑定相关接口（profile 页 GitHub 绑定/解绑/状态查询）
 */

import { bridgeT, reqResolve } from '@pkg/utils'
import type { ResponseChain } from '@pkg/utils'
import request from '@/api/request'

/** 旧 api 隧道已废弃，避免历史部署环境变量仍把 OAuth 请求打到 502 旧域。 */
const LEGACY_API_BASE = 'https://api.fight4beauty.com'
const PRODUCTION_BACKEND_BASE = 'https://play.fight4beauty.com'

/** GitHub OAuth 专用后端基址：state/ticket 存在后端进程内存，授权入口、config 探测、
 *  票据交换必须与 GitHub 回调落在同一后端实例（本地开发回调固定在生产后端，故 dev 直连）。
 *  生产环境 VITE_GITHUB_OAUTH_BASE 未配置时回落 VITE_APP_BASE_API（同源为空串）。 */
const rawGithubBase = import.meta.env.VITE_GITHUB_OAUTH_BASE || import.meta.env.VITE_APP_BASE_API || ''
export const GITHUB_OAUTH_BASE: string = rawGithubBase === LEGACY_API_BASE ? PRODUCTION_BACKEND_BASE : rawGithubBase

export interface GithubBindStatus {
  bound: boolean
  githubLogin: string | null
}

/** 查询当前账号的 GitHub 绑定状态 */
export const getGithubBindStatus = (): Promise<ResponseChain<GithubBindStatus> | null> =>
  reqResolve(request.get('/api/auth/github/bind-status')).reqToast({ showSuccess: false, errorMsg: bridgeT('api.github.bindStatusFail', '获取绑定状态失败') })

/** 发起 GitHub 绑定：返回 GitHub 授权页地址（整页跳转），绑定态由服务端写入 state。
 *  必须走 GITHUB_OAUTH_BASE：state 存后端进程内存，与 GitHub 回调（固定生产）同实例；
 *  front 带完整当前路径（origin+pathname）供后端白名单校验后随 state 回跳——
 *  绑定回调要落回发起页（/setting/profile）而非首页，错误提示原地弹出。 */
export const bindGithub = (syncProfile: boolean): Promise<ResponseChain<{ authorizeUrl: string }> | null> =>
  reqResolve(
    request.post(`${GITHUB_OAUTH_BASE}/api/auth/github/bind`, null, {
      params: { syncProfile, front: window.location.origin + window.location.pathname },
    })
  ).reqToast({ showSuccess: false, errorMsg: bridgeT('api.github.bindStartFail', '发起绑定失败') })

/** 解绑 GitHub 账号 */
export const unbindGithub = (): Promise<ResponseChain<null> | null> =>
  reqResolve(request.delete('/api/auth/github/bind')).reqToast({ successMsg: bridgeT('api.github.unbound', '已解绑'), errorMsg: bridgeT('api.github.unbindFail', '解绑失败') })
