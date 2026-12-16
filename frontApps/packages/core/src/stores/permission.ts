import { defineStore } from 'pinia'
import { computed, ref } from 'vue'

/**
 * 权限数据（多角色 RBAC + 权限码，2026-11-18 权限体系重建 P1）
 *
 * 数据源：GET /permission/current → { roles, permissions, isSuperAdmin }
 *   - roles：启用角色名数组（向后兼容字段）
 *   - permissions：权限码并集（admin 超管后端不下发全量码，置空）
 *   - isSuperAdmin：admin 超管短路标记（放行一切）
 * 老格式 { roles } 也能吃：permissions 置空 + isAdmin（角色名）短路兜底。
 */
export interface UserRolesInfo {
  roles: string[]
  permissions?: string[]
  isSuperAdmin?: boolean
}

/**
 * 权限 Store
 * 管理用户角色与权限码，供路由守卫、侧边栏过滤、v-auth/Auth 与按钮级控制消费
 */
const usePermissionStore = defineStore('PERMISSION', () => {
  // State
  const roles = ref<string[]>([])
  const permissions = ref<string[]>([])
  const superAdmin = ref(false)
  // 显式加载标记,避免「roles 数组长度恒等于 0 时误判未加载」
  const loaded = ref(false)

  // Getters
  /**
   * 是否已加载权限数据
   */
  const isLoaded = computed(() => loaded.value)

  /**
   * 是否为管理员（角色名口径，渐进迁移期保留）
   */
  const isAdmin = computed(() => {
    return roles.value.includes('admin')
  })

  /**
   * 是否为超管（权限码口径）：后端 isSuperAdmin 标记，或角色名含 admin 的兜底
   * （老格式 {roles} 响应没有 isSuperAdmin 字段时，按角色名短路，行为与重建前一致）
   */
  const isSuperAdmin = computed(() => {
    return superAdmin.value || isAdmin.value
  })

  // Actions
  /**
   * 设置权限数据（兼容新旧两种响应格式）
   * @param data { roles, permissions?, isSuperAdmin? } 或老格式 { roles }
   */
  const setPermissions = (data: UserRolesInfo) => {
    roles.value = data.roles || []
    permissions.value = data.permissions || []
    superAdmin.value = !!data.isSuperAdmin
    loaded.value = true
  }

  /**
   * 兼容旧调用方的方法名（等价 setPermissions，语义不变）
   */
  const setRoles = (data: UserRolesInfo) => {
    setPermissions(data)
  }

  /**
   * 检查是否有指定角色（任一命中即通过；admin 拥有所有角色语义上的全量权限）
   */
  const hasRole = (role: string | string[]): boolean => {
    if (isAdmin.value) return true
    const rolesList = Array.isArray(role) ? role : [role]
    return rolesList.some(r => roles.value.includes(r))
  }

  /**
   * 检查是否有指定权限码（任一命中即通过；超管恒放行）
   * @param code 单个权限码或码数组（数组 = 任一命中，与 v-auth="['a','b']" 语义一致）
   */
  const hasPermission = (code: string | string[]): boolean => {
    if (isSuperAdmin.value) return true
    const codes = Array.isArray(code) ? code : [code]
    return codes.some(c => permissions.value.includes(c))
  }

  /**
   * 清除权限数据
   */
  const clearPermissions = () => {
    roles.value = []
    permissions.value = []
    superAdmin.value = false
    loaded.value = false
  }

  return {
    // State
    roles,
    permissions,
    // Getters
    isLoaded,
    isAdmin,
    isSuperAdmin,
    // Actions
    setRoles,
    setPermissions,
    hasRole,
    hasPermission,
    clearPermissions
  }
})

/**
 * 角色检查辅助函数
 * @param role 角色名称
 * @returns 是否有角色
 */
export const withRole = (role: string | string[]): boolean => {
  const permissionStore = usePermissionStore()
  return permissionStore.hasRole(role)
}

/**
 * 权限码检查辅助函数
 * @param code 权限码（或码数组）
 * @returns 是否有权限
 */
export const withPermission = (code: string | string[]): boolean => {
  const permissionStore = usePermissionStore()
  return permissionStore.hasPermission(code)
}

export default usePermissionStore
