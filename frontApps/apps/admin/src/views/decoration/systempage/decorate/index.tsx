/**
 * 系统页面装修路由元信息
 * 路由：/decoration/systempage/decorate
 * 职责：声明纯界面模式与菜单隐藏状态；实际组件由 router/auto.ts 从 @pkg/decoration 懒加载承接
 * 承接组件：@pkg/decoration/system-page-decorate
 */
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
