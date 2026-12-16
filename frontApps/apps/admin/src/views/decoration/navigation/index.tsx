import type { RouteMeta } from '@/router/routeMeta'

// 装修域页面路由组件改由 router/auto.ts 的 nativeLazyComponents 提供（同 systempage/list 说明）。
export const routeMeta: RouteMeta = {
  title: '装修列表',
  description: '查看和管理所有装修页面，支持新建、编辑、删除操作。',
  keywords: ['装修列表', '页面管理'],
  keepAlive: true,
  order: 9,
  hideInMenu: true,
  role: 'admin'
}
