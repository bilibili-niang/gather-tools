import { defineStore } from 'pinia'
import { LOGIN_IDENTITY } from '@pkg/config'
import { usePermissionStore, useUserStore } from '@pkg/core'
import request from '@/api/request'
import { isJwtValid } from '@pkg/utils'

// UserInfo 真源自 2026-11-19 迁入 contracts auth.ts（P2 批次）——
// app 内 JWT 解码形态只需 id/avatar/userName 三字段，从权威版 Pick 派生
import type { UserInfo as ContractUserInfo } from '@zandian/contracts'

export type UserInfo = Pick<ContractUserInfo, 'id' | 'avatar' | 'userName'>

interface State {
  token: string | null
  userInfo: UserInfo | null
}

const USER_KEY = 'USER_INFO'

function loadState(): State {
  const token = localStorage.getItem(LOGIN_IDENTITY)
  const rawUser = localStorage.getItem(USER_KEY)
  const userInfo = rawUser ? (JSON.parse(rawUser) as UserInfo) : null
  return { token, userInfo }
}

export const useAuthStore = defineStore('auth', {
  state: (): State => ({ ...loadState() }),
  getters: {
    isLogin: (s) => {
      if (!s.token) return false
      // 检查 token 是否有效（未过期）
      return isJwtValid(s.token)
    },
  },
  actions: {
    setAuth(token: string, userInfo: UserInfo) {
      this.token = token
      this.userInfo = userInfo
      localStorage.setItem(LOGIN_IDENTITY, token)
      localStorage.setItem(USER_KEY, JSON.stringify(userInfo))
    },
    /** 初始化权限数据：登录后调用 /permission/current */
    async initPermission() {
      try {
        // 直接使用 request（不经过 reqResolve），以便捕获 401 错误并静默处理
        const res = await request.get('/api/permission/current', { silent401: true })
        const data = (res as any)?.data
        if (data) {
          const permissionStore = usePermissionStore()
          permissionStore.setPermissions(data)
        }
      } catch (error: any) {
        // Token 过期或无效：静默清除本地认证信息，不弹登录框（预期路径，保持静默）
        if (error?.response?.status === 401) {
          this.clear()
          localStorage.removeItem('Blade-Auth')
        } else {
          // 非 401 的加载失败不能零痕迹（B14 修复：原来静默吞掉，菜单缺失无从排查）
          console.error('[initPermission] 权限加载失败', error)
        }
      }
    },
    clear() {
      this.token = null
      this.userInfo = null
      localStorage.removeItem(LOGIN_IDENTITY)
      localStorage.removeItem(USER_KEY)
    },
    /** 退出登录：清除所有认证信息 */
    async logout() {
      // 清除当前 store 的认证状态
      this.clear()
      // 清除 Blade-Auth（核心认证 Token）
      localStorage.removeItem('Blade-Auth')
      // 同步清除 core 包中的 userStore（路由守卫依赖它判断登录状态）
      try {
        const userStore = useUserStore()
        userStore.userInfo = null
      } catch (e) {
        // core store 可能未初始化，忽略
      }
      // 清除权限 store
      try {
        const permissionStore = usePermissionStore()
        permissionStore.clearPermissions()
      } catch (e) {
        // core store 可能未初始化，忽略
      }
    },
    // 从本地存储初始化登录状态（若存在则设置到 store）
    initFromLocal() {
      const { token, userInfo } = loadState()
      if (token && userInfo) {
        // 检查 token 是否有效（未过期）
        if (isJwtValid(token)) {
          this.token = token
          this.userInfo = userInfo
        } else {
          // Token 已过期，清除本地存储的认证信息
          this.clear()
          localStorage.removeItem('Blade-Auth')
        }
      }
    }
  },
})
