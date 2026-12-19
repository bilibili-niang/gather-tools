/**
 * 导航管理路由元信息
 * 路由：/decoration/list
 * 职责：声明菜单标题、角色与缓存语义；实际组件由 router/auto.ts 从 @pkg/decoration 懒加载承接
 * 承接组件：@pkg/decoration/navigation-list
 */
import type { RouteMeta } from '@/router/routeMeta'

// 装修域页面路由组件改由 router/auto.ts 的 nativeLazyComponents 提供（同 systempage/list 说明）。
// 本页原默认导出为渲染 <NavigationList/> 的壳，现由 @pkg/decoration/navigation-list 子路径承接。
export const routeMeta: RouteMeta = {
  title: '导航管理',
  description: '管理小程序与 H5 的导航菜单配置。',
  keywords: ['导航管理', '菜单配置'],
  keepAlive: true,
  order: 3,
  role: 'admin'
}
