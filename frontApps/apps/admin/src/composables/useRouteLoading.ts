/**
 * 路由导航 loading 状态（2026-11-25 详情页「无骨架」修复 · A 方案）
 *
 * 背景：C 端详情页组件走 import.meta.glob 懒加载，chunk 加载期整页白屏——
 * 页面自带骨架只在组件挂载后（loading=true）才渲染，覆盖不到 chunk 加载段，
 * 用户点进详情页第一眼是空的。本 composable 在导航期间提供一个全局骨架，
 * 与页面自带骨架无缝衔接（导航完成 → 组件挂载 → 页面骨架接管）。
 *
 * 用法：
 *   router.beforeEach(to => { if (needRouteSkeleton(to.path)) startRouteLoading() })
 *   router.afterEach(() => finishRouteLoading())
 *   MainLayout 渲染层：routeLoading.value ? <RouteLoadingSkeleton /> : <原内容>
 */
import { ref } from 'vue'

/** 全局导航骨架开关（模块级单例，MainLayout 与路由守卫共享同一实例） */
export const routeLoading = ref(false)

let timer: ReturnType<typeof setTimeout> | null = null

/** 开始导航骨架；延迟 120ms 才显示，避免已缓存 chunk 的快导航闪一下骨架 */
export function startRouteLoading(): void {
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => {
    routeLoading.value = true
    timer = null
  }, 120)
}

/** 结束导航骨架（立即收，交给页面自带骨架） */
export function finishRouteLoading(): void {
  if (timer) {
    clearTimeout(timer)
    timer = null
  }
  routeLoading.value = false
}

/**
 * 是否需要路由骨架：目前仅 C 端详情类页面（chunk 较大 + 接口等待长，
 * 且页面自带骨架的 purePage 布局与本骨架同构）。
 * 管理端页面不启用——它们有侧边栏/顶栏外壳，整页替换骨架反而割裂。
 */
export function needRouteSkeleton(path: string): boolean {
  return /^\/share\/(detail|work)\//.test(path)
}
