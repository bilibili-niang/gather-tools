/**
 * 账号配置页
 * 路由：/setting/account
 * 职责：装配账号配置路由元信息，实际账号列表界面由 @pkg/core AccountTable 提供
 * 上游组件：@pkg/core AccountTable
 */
import type { RouteMeta } from '@/router/routeMeta'
import { AccountTable } from '@pkg/core'

export const routeMeta: RouteMeta = {
  title: '账号配置',
  order: 1000,
  role: 'admin'
}

export default AccountTable