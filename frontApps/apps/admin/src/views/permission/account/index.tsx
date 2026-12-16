import { defineComponent } from 'vue'
import type { RouteMeta } from '@/router/routeMeta'
import { PERMISSION_CODES } from '@zandian/contracts'
import { AccountPage } from '@pkg/core'

export const routeMeta: RouteMeta = {
  title: '账号管理',
  description: '管理系统用户账号，支持创建、编辑、禁用、删除用户。',
  keywords: ['账号管理', '用户管理', '用户列表'],
  requiresAuth: true,
  order: 805,
  role: 'admin',
  permission: PERMISSION_CODES.PERMISSION_ACCOUNT
}

export default defineComponent({
  name: 'PermissionAccountPage',
  setup() {
    return () => <AccountPage/>
  }
})
