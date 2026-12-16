import { computed } from 'vue'
import { useAuthStore } from '@/store/auth'
import { useLoginGuard } from '@pkg/core'
import { emitter } from '@pkg/core'
import { jumpLanding, jumpMyResume, jumpPlayHistory, jumpSettingAccount, jumpWelcome } from '@/router/jump'
import { bridgeT } from '@pkg/utils'

/**
 * 用户下拉菜单公共逻辑
 * 供 LandingHeader 和 MainLayout 共用
 */
export function useUserDropdown() {
  const auth = useAuthStore()
  const { requireLogin } = useLoginGuard()


  const userName = computed(() => auth.userInfo?.userName || bridgeT('common.userDefault'))

  // UserDropdown 的 avatar prop 契约是 string | undefined（undefined 与 null 同为无头像语义）
  const avatar = computed(() => auth.userInfo?.avatar || undefined)

  const initials = computed(() => String(userName.value || 'U').slice(0, 1).toUpperCase())

  const onLogout = async () => {
    try {
      await auth.logout()
    } catch (e) {
      // ignore
    } finally {
      jumpLanding()
    }
  }

  // 2026-10-05 令牌过期感知：菜单按 isLogin（含 JWT 有效期检查）分支渲染——
  // 过期令牌不再展示「已登录菜单」，用户菜单点开即见「登录」入口（原现象：
  // 头像显示已登录、点击却弹重登框，登录态与令牌有效期脱钩）
  const menuItems = computed(() =>
    auth.isLogin
      ? [
          { label: bridgeT('menu.myResume'), onClick: () => requireLogin(() => jumpMyResume()) },
          { label: bridgeT('menu.playHistory'), onClick: () => requireLogin(() => jumpPlayHistory()) },
          { label: bridgeT('menu.accountSetting'), onClick: () => requireLogin(() => jumpSettingAccount()) },
          { label: bridgeT('menu.enterAdmin'), onClick: () => requireLogin(() => jumpWelcome()) },
          { label: bridgeT('menu.logout'), onClick: onLogout, danger: true },
        ]
      : [
          { label: bridgeT('auth.login.submit'), onClick: () => emitter.emit('login-required', {}) },
        ],
  )

  return { auth, userName, avatar, initials, menuItems }
}
