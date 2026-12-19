/**
 * 系统页面管理路由元信息
 * 路由：/decoration/systempage/list
 * 职责：声明菜单标题、权限码与缓存语义；实际组件由 router/auto.ts 从 @pkg/decoration 懒加载承接
 * 承接组件：@pkg/decoration/system-list
 * 权限码：PERMISSION_CODES.DECORATION_SYSTEMPAGE_LIST
 */
import type { RouteMeta } from '@/router/routeMeta'
import { PERMISSION_CODES } from '@zandian/contracts'
import { ROUTE_META_PURE } from '@pkg/core'

// 装修域页面路由组件改由 router/auto.ts 的 nativeLazyComponents 提供（vue-router 原生懒加载），
// 本文件仅保留 routeMeta 供 eager 收集（菜单/守卫语义），default 不再被渲染。
// 历史坑见 auto.ts nativeLazyComponents 注释（defineAsyncComponent 在 dev 下解析后不触发重渲染）。
export const routeMeta: RouteMeta = {
  title: '系统页面管理',
  description: '管理系统预设页面，自定义页面内容和样式。',
  keywords: ['系统页面', '页面模板'],
  hideInMenu: false,
  keepAlive: true,
  // 是否隐藏侧边菜单
  [ROUTE_META_PURE]: false,
  order: 1,
  role: 'admin',
  // 覆盖路径派生：/decoration/systempage/list 首末段派生会与 /decoration/list 撞码
  // decoration:list（permission-manifest 实测唯一撞车点），按 §2.2 permission 字段覆盖
  permission: PERMISSION_CODES.DECORATION_SYSTEMPAGE_LIST
}
