import router from '@/router'

// ============================================================
// 路由路径常量 — 统一管理项目中所有路由路径，避免硬编码字符串
// ============================================================
export const RoutePath = {
  // 首页
  LANDING: '/landing',
  WELCOME: '/welcome',
  HOME: '/home',

  // 简历
  RESUME_HOME: '/resume/home',
  RESUME_CREATE: '/resume/create',
  RESUME_LIST: '/resume/list',

  // 设置
  SETTING_ACCOUNT: '/setting/profile'
} as const

// ============================================================
// 路由跳转函数 — 封装常用跳转逻辑，统一管理
// ============================================================
// 死导出清理（B14）：redirectIndex（指向已不存在的 /home/template）、jumpTemplate
// （/template 目录已删）、jumpTest 与 RoutePath.TEST 系列（/test 已下线，
// auto.ts glob 排除 views/test/**）全仓零引用，已删除

/** 返回上一页 */
export const jumpBack = () => {
  router.back()
}

/** 跳转落地页 */
export const jumpLanding = () => {
  router.push(RoutePath.LANDING)
}

/** 跳转欢迎页（进入管理后台入口） */
export const jumpWelcome = () => {
  router.push(RoutePath.WELCOME)
}

/** 跳转我的简历 */
export const jumpMyResume = () => {
  router.push(RoutePath.RESUME_HOME)
}

/** 跳转播放历史（2026-10-15 播放记录需求） */
export const jumpPlayHistory = () => {
  router.push('/history')
}

/** 跳转新建简历 */
export const jumpCreateResume = () => {
  router.push(RoutePath.RESUME_CREATE)
}

/** 跳转简历列表 */
export const jumpResumeList = () => {
  router.push(RoutePath.RESUME_LIST)
}

/** 跳转账号设置 */
export const jumpSettingAccount = () => {
  router.push(RoutePath.SETTING_ACCOUNT)
}

/** 滚动到落地页顶部 */
export const scrollToTop = () => {
  const main = document.querySelector('.landing-main') as HTMLElement | null
  if (main) {
    main.scrollTo({ top: 0, behavior: 'smooth' })
  }
}
