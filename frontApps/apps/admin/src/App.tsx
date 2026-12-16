import { BaseApp, emitter } from '@pkg/core'
import { defineComponent, onMounted } from 'vue'
import { RouterView } from 'vue-router'
import { Analytics } from '@vercel/analytics/vue'
import '@pkg/styles'
import './app.scss'
import { initTheme } from '@/composables/theme'
import { createDebugLogger } from '@pkg/debug'
import { openLoginModal, waitForLogin } from '@/composables/authFlow'
import { useGithubCallback } from '@/composables/useGithubCallback'
import { SpeedInsights } from "@vercel/speed-insights/vue"
import type { LoginRequiredEvent } from '@pkg/core'

export default defineComponent({
  name: 'App',
  setup() {
    // 初始化主题（优先本地存储；否则跟随系统偏好）
    initTheme()

    // GitHub OAuth 回调落地（2026-10-28，B14 统一抽到 useGithubCallback）：
    // 登录（github_ticket → exchange 换登录态）与绑定（github_bind 提示）两条路径
    // 都在根组件 setup 顶层消费，任何页面落地都能命中
    useGithubCallback()

    // 监听登录请求事件（@pkg/core 的 useLoginGuard requireLogin 未登录时发 'login-required'，
    // 此处桥接到本应用 authFlow 登录框；hook 本身不注册监听，无需调用）。
    // emitter 为 @pkg/core 静态导出，setup 同步注册——异步注册存在事件丢失窗口（B14 修复）
    emitter.on('login-required', async (event) => {
      // mitt 未标注事件映射（默认 Handler<unknown>），载荷契约实为 LoginRequiredEvent（@pkg/core useLoginGuard emit），一次性收窄
      const evt = event as LoginRequiredEvent
      openLoginModal()
      try {
        await waitForLogin()
      } catch {
        // 用户取消登录（关闭弹窗）会 reject，此时不执行后续受保护回调
        return
      }
      if (evt?.callback) {
        await evt.callback()
      }
    })

    // 调试日志捕获：仅在开发模式启用，build-only 打包时通过 import.meta.env.DEV 被 Vite tree-shake 掉
    if (import.meta.env.DEV) {
      onMounted(() => {
        createDebugLogger()
      })
    }

    return () => (
      <>
        <BaseApp>
          <RouterView/>
          {/* Vercel 统计：dev 下 SDK 会刷 debug 日志并注册 unload，仅生产挂载 */}
          {import.meta.env.PROD ? (
            <>
              <Analytics mode="auto" />
              <SpeedInsights/>
            </>
          ) : null}
        </BaseApp>
      </>
    )
  }
})
