import { defineComponent } from 'vue'
import type { RouteMeta } from '@/router/routeMeta'
import { PERMISSION_CODES } from '@zandian/contracts'
import { PermissionListPage } from '@pkg/core'
// 构建期同源清单：与 vite-plugin-permission-collect 产物一致，同步按钮提交的就是本构建的码
import manifest from '../../../../permission-manifest.json'

export const routeMeta: RouteMeta = {
  title: '权限点管理',
  description: '权限码运维排查：查码、来源、启停、手工补码、同步前端清单。',
  keywords: ['权限点', '权限码', 'RBAC'],
  requiresAuth: true,
  order: 802,
  role: 'admin',
  permission: PERMISSION_CODES.PERMISSION_LIST
}

export default defineComponent({
  name: 'PermissionListPage',
  setup() {
    return () => <PermissionListPage manifest={manifest as any} />
  }
})
