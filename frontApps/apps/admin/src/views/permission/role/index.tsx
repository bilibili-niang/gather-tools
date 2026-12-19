/**
 * 角色管理页
 * 路由：/permission/role
 * 职责：装配角色管理权限码与路由元信息，实际界面由 @pkg/core RolePage 提供
 * 上游组件：@pkg/core RolePage
 * 权限码：PERMISSION_CODES.PERMISSION_ROLE
 */
import { defineComponent } from 'vue'
import { PERMISSION_CODES } from '@zandian/contracts'
import { RolePage } from '@pkg/core'

export const routeMeta = {
  title: '角色管理',
  description: '创建、编辑、删除系统角色，分配功能与接口权限。',
  keywords: ['角色管理', 'RBAC'],
  requiresAuth: true,
  order: 801,
  role: 'admin',
  permission: PERMISSION_CODES.PERMISSION_ROLE
}

export default defineComponent({
  name: 'PermissionRolePage',
  setup() {
    return () => <RolePage />
  }
})
