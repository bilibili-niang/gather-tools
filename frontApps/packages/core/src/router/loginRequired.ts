/**
 * 「需要登录」处理器注册点。
 *
 * core 层不感知登录 UI 形态（独立登录页已删除），由各应用在启动时注册：
 * admin 应用注册为打开全局登录弹窗（composables/authFlow 的 openLoginModal）。
 * 触发方：core 路由守卫（未登录访问受保护路由）、core 请求层 401、登出流程。
 */
let loginRequiredHandler: (() => void) | null = null

export const setLoginRequiredHandler = (handler: () => void) => {
  loginRequiredHandler = handler
}

export const triggerLoginRequired = () => {
  loginRequiredHandler?.()
}
