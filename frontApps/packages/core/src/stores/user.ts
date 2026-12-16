import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import request from '../api/request'
import { message, Modal } from '@pkg/ui'
import { $logout } from '../api/login'
import { triggerLoginRequired } from '../router/loginRequired'

interface IUserInfo {
  account: string
  avatar: string | null
  id: string
  name: string
  phone: string
  realName: string | null
  status: number
}

const useUserStore = defineStore('USER', () => {
  const userInfo = ref<IUserInfo | null>(null)
  const isLogin = computed(() => {
    return userInfo.value !== null
  })
  const getUserInfo = async () => {
    try {
      const res = await request({
        url: '/api/user/me',
        method: 'get',
        silent401: true
      })
      userInfo.value = res.data
    } catch (error: any) {
      // Token 过期或无效：静默清除本地认证信息，不弹登录框
      if (error?.response?.status === 401) {
        localStorage.removeItem('Blade-Auth')
        localStorage.removeItem('USER_INFO')
        userInfo.value = null
      }
    }
  }

  getUserInfo()

  const logout = () => {
    Modal.confirm({
      title: '退出登录',
      content: '您确定要退出登录吗？',
      onOk: async () => {
        const msg = message.info('正在退出登录...')
        // 立即清除本地认证信息，不依赖 API 响应
        userInfo.value = null
        localStorage.removeItem('Blade-Auth')
        try {
          await $logout()
        } catch {
          // 即使退出接口失败，本地已清除，直接跳转
        } finally {
          msg?.()
          // 动态导入 router 避免循环依赖
          const { default: router } = await import('../router')
          setTimeout(() => {
            // 回公开首页并打开登录入口（admin 为登录弹窗），与「登录页已删除」后的登录流程统一
            router.replace('/')
            triggerLoginRequired()
            message.info('您已安全退出登录')
          }, 500)
        }
      }
    })
  }

  /** 更新本地 userInfo（不请求后端，用于保存成功后同步状态） */
  const updateLocalUserInfo = (partial: Partial<IUserInfo>) => {
    if (userInfo.value) {
      Object.assign(userInfo.value, partial)
    }
  }

  return {
    userInfo,
    isLogin,
    getUserInfo,
    logout,
    updateLocalUserInfo,
  }
})

export default useUserStore
