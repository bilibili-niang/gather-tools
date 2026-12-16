/**
 * 登录守卫 Hook
 * 用于包装需要登录才能执行的操作
 *
 * 使用方式：
 * 1. 在需要登录检查的地方使用 requireLogin 包装动作
 * 2. 在 App.vue 中监听 'login-required' 事件，打开登录框
 *
 * @example
 * ```tsx
 * import { useLoginGuard } from '@pkg/core'
 *
 * const { requireLogin } = useLoginGuard()
 *
 * <Button onClick={() => requireLogin(() => jumpCreateResume())}>
 *   开始制作简历
 * </Button>
 * ```
 *
 * 在 App.vue 中监听：
 * ```tsx
 * import emitter from '@pkg/core/src/utils/emitter'
 *
 * emitter.on('login-required', async (callback) => {
 *   openLoginModal()  // 打开登录框
 *   await waitForLogin()  // 等待登录成功
 *   callback?.()  // 执行回调
 * })
 * ```
 */
import emitter from '../utils/emitter'
import useUserStore from '../stores/user'

export interface LoginRequiredCallback {
  (): void | Promise<void>
}

export interface LoginRequiredEvent {
  callback?: LoginRequiredCallback
}

export function useLoginGuard() {
  const userStore = useUserStore()

  /**
   * 需要登录的操作包装器
   * - 已登录：直接执行 action
   * - 未登录：发出 'login-required' 事件，外部监听并打开登录框，登录成功后执行 action
   *
   * @param action 需要登录后才能执行的动作
   */
  const requireLogin = async (action: () => void | Promise<void>) => {
    if (userStore.isLogin) {
      // 已登录，直接执行
      return action()
    }

    // 未登录，发出登录请求事件
    // 外部（如 apps/admin 的 App.vue）监听此事件，打开登录框
    return new Promise<void>((resolve, reject) => {
      emitter.emit('login-required', {
        callback: async () => {
          try {
            await action()
            resolve()
          } catch (e) {
            reject(e)
          }
        }
      })
    })
  }

  return {
    requireLogin
  }
}
