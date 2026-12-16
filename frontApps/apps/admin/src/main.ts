import { createApp } from 'vue'
import { createPinia } from 'pinia'
import './styles/common.scss'
import App from './App'
import router from './router'
import { i18n } from '@/locales'
import { initLocale } from '@/composables/useLocale'
import { setAppTranslator } from '@pkg/utils'
import { setCoreTranslator } from '@pkg/core'
import { useAuthStore } from '@/store/auth'
import { authDirective, Auth } from '@pkg/core'

const app = createApp(App)
const pinia = createPinia()
app.use(pinia)

// 多语言（.docs/11-25/admin多语言需求.md）：i18n 必须先于 mount 安装
// initLocale：检测持久化语言 → 同步 html lang/dayjs/antd locale → en/ja 消息异步装载
app.use(i18n)
initLocale()
// 命令式代码翻译桥(commonDelete/assertBatchLimit 等非组件层,见 utils i18nBridge)
setAppTranslator((key, params) => i18n.global.t(key, params as any))
setCoreTranslator((key, params) => i18n.global.t(key, params as any))

// 权限指令与包裹组件全局注册（权限体系重建 P1：v-auth / <Auth>）
app.directive('auth', authDirective)
app.component('Auth', Auth)

// 全局错误捕获：方便线上定位渲染期异常（仅记录，不弹 toast）
app.config.errorHandler = (err: any, instance: any, info: string) => {
  console.error('[GlobalError]', err, 'component:', instance?.$options?.name || instance?.type?.name, 'info:', info)
  if (typeof window !== 'undefined') {
    (window as any).__LAST_GLOBAL_ERROR__ = {
      message: err?.message,
      stack: err?.stack,
      component: instance?.$options?.name || instance?.type?.name,
      info,
      timestamp: Date.now()
    }
  }
}

// 显式从本地初始化登录态（若有）
const auth = useAuthStore()
auth.initFromLocal()
// 若已登录（刷新页面），异步加载权限数据，避免权限 store 为空导致路由跳 404
if (auth.isLogin) {
  auth.initPermission().catch((e) => {
    // 权限加载失败必须留痕（内层 auth.ts 仅静默 401 清理），否则菜单缺失无从排查（B14 修复）
    console.error('[initPermission] 权限加载失败', e)
  })
}

app.use(router)

// hash → history 深链兼容（2026-10-09 路由切 history）：历史分享的 /#/share/detail/xxx、/#/s/xxx 链接，
// 浏览器请求 / 后 vue-router（history 模式）不读 fragment，需手动转移到真实路径（含 query）
if (typeof window !== 'undefined' && window.location.hash.startsWith('#/')) {
  const legacyPath = window.location.hash.slice(1)
  if (legacyPath !== '/') void router.replace(legacyPath).catch(() => {})
}

// 已移除 notify 安装，改用 message.*
const vm = app.mount('#app')

// 标记应用已挂载，用于隐藏 index.html 中的 #app-loading
// 使用 rAF 确保样式与 DOM 更新后再标记；并提供定时兜底
requestAnimationFrame(() => {
  const el = document.getElementById('app')
  if (el && !el.hasAttribute('data-mounted')) {
    el.setAttribute('data-mounted', '')
  }
})
setTimeout(() => {
  const el = document.getElementById('app')
  if (el && !el.hasAttribute('data-mounted')) {
    el.setAttribute('data-mounted', '')
  }
}, 3000)
