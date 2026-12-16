import type { RouteMeta } from '@/router/routeMeta'
import { ROUTE_META_PURE } from '@pkg/core'

// 装修域页面路由组件改由 router/auto.ts 的 nativeLazyComponents 提供（同 systempage/list 说明）。
export const routeMeta: RouteMeta = {
  title: '新建装修页面',
  hideInMenu: true,
  // 是否隐藏侧边菜单
  [ROUTE_META_PURE]: true,
  order: 1000,
  role: 'admin'
}
