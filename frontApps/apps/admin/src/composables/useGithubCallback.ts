import { message, Modal } from '@pkg/ui'
import router from '@/router'
import request from '@/api/request'
import { GITHUB_OAUTH_BASE } from '@/api/github'
import { useAuthStore } from '@/store/auth'
import type { UserInfo } from '@/store/auth'
import { notifyLoginSuccess } from '@/composables/authFlow'
import { bridgeT } from '@pkg/utils'

/**
 * GitHub OAuth 回调落地（2026-10-28，B14 自 App.tsx 抽出）：
 * - 登录场景：后端 302 回首页带一次性 github_ticket，此处 exchange 换登录态 → setAuth → 清参数。
 *   放根组件 setup 顶层任何页面落地都能消费。
 * - 绑定场景：账号设置-安全绑定成功后端 302 回首页带 github_bind=ok，此处只提示并清参数
 *   （绑定状态由账号设置页自己拉 bind-status）；失败走 github_error 既有提示位。
 */

/** 清 URL 上的回调参数。必须等 router ready：vue-router 初始化的规范化 replace 会把原始
 *  URL（含回调参数）写回 history，直接 replaceState 会被竞态覆盖（实测线上复现）。
 *  router 就绪后再清，一次覆盖成功/失败两条路径——ticket 是一次性的，失败也不该留在 URL 里反复重放。
 *  用 currentRoute.path（router 视角、不含 base/不含 query）而非 window.location.pathname：
 *  base 部署（本地 /pkg-admin/）下 pathname 含 base 前缀，replace 进去会被当应用内 path
 *  匹配失败 → 整页 404（2026-11-13 实测）；currentRoute.path 原地清参，base 安全 */
const clearUrlParam = (key: string) => {
  router.isReady().then(() => {
    if (new URLSearchParams(window.location.search).has(key)) {
      void router.replace(router.currentRoute.value.path)
    }
  })
}

/** GitHub 登录回调（github_ticket）。exchange 必须打到与 GitHub 回调同一后端实例
 * （ticket 在该进程内存里）；本地开发留空走同源 /api，由 Vite proxy 转到本地后端 */
const handleGithubTicket = (ticket: string) => {
  clearUrlParam('github_ticket')
  request<{ token: string; userInfo: UserInfo }>({
    url: `${GITHUB_OAUTH_BASE}/api/auth/github/exchange`,
    method: 'get',
    params: { ticket },
    noToken: true,
  })
    .then((res) => {
      // 拦截器已返回业务体（ResponseData），直接取 data；token 缺失（含 200+success:false）显式报错
      const data = res?.data
      if (data?.token) {
        useAuthStore().setAuth(data.token, data.userInfo)
        notifyLoginSuccess() // 关闭跳转前遗留的登录弹窗并唤醒等待者
        message.success(bridgeT('auth.github.loginSuccess'))
      } else {
        message.error(bridgeT('auth.github.loginFail'))
      }
    })
    .catch(() => message.error(bridgeT('auth.github.loginFail')))
}

/** GitHub 绑定回调（github_bind） */
const handleGithubBind = (bindState: string) => {
  if (bindState === 'ok') message.success(bridgeT('auth.github.bindSuccess'))
  clearUrlParam('github_bind')
}

/** github_error 错误码 → 用户提示（后端 AuthGithubController.callback 302 回跳携带） */
const GITHUB_ERROR_MSG: Record<string, string> = {
  not_configured: bridgeT('auth.github.err.notConfigured'),
  state: bridgeT('auth.github.err.state'),
  token: bridgeT('auth.github.err.token'),
  user: bridgeT('auth.github.err.user'),
  server: bridgeT('auth.github.err.server'),
  bind_user_gone: bridgeT('auth.github.err.bindUserGone'),
  bind_conflict: bridgeT('auth.github.err.bindConflict'),
  bind_taken: bridgeT('auth.github.err.bindTaken'),
}

/** 根组件 setup 顶层调用：按 URL 参数分流登录/绑定/错误三条回调路径 */
export function useGithubCallback() {
  const githubTicket = new URLSearchParams(window.location.search).get('github_ticket')
  if (githubTicket) handleGithubTicket(githubTicket)

  const githubBind = new URLSearchParams(window.location.search).get('github_bind')
  if (githubBind) handleGithubBind(githubBind)

  const githubError = new URLSearchParams(window.location.search).get('github_error')
  if (githubError) {
    // 弹窗而非 3 秒 toast：绑定失败（bind_*）曾因「toast 一闪而过 + 落点离开发起页」
    // 被用户感知为「点了没反应」（2026-11-13 实测）——Modal 点确定才关，必看到
    Modal.confirm({
      title: githubError.startsWith('bind_') ? bridgeT('auth.github.bindFail') : bridgeT('auth.github.loginFailTitle'),
      content: GITHUB_ERROR_MSG[githubError] || bridgeT('auth.github.err.retry'),
      okText: bridgeT('common.gotIt'),
    })
    clearUrlParam('github_error')
  }
}
