import type { RouteMeta } from '@/router/routeMeta'
import { ROUTE_META_PURE } from '@pkg/core'

// 装修域页面路由组件改由 router/auto.ts 的 nativeLazyComponents 提供（同 systempage/list 说明）。
export const routeMeta: RouteMeta = {
  title: '系统页面装修',
  hideInMenu: true,
  // 纯界面模式：进入装修页时隐藏布局与菜单
  [ROUTE_META_PURE]: true,
  order: 1001,
  role: 'admin'
}
