import request from './request'
import { reqResolve } from '@pkg/utils'
import type { ResponseChain } from '@pkg/utils'

/**
 * 角色（角色制权限模型，2026-09 重构）
 * 细粒度权限/菜单 API 已随 permissions、menus 表一并移除
 */
export interface Role {
  id: string
  name: string
  displayName: string
  description?: string
  status: number
  isDefault: boolean
  dataScope?: number
  createdAt?: string
  updatedAt?: string
}

/**
 * 当前用户角色信息
 */
export interface UserRolesInfo {
  roles: string[]
}

/**
 * 创建角色数据
 */
export interface CreateRoleData {
  name: string
  displayName: string
  description?: string
  status?: number
  isDefault?: boolean
  dataScope?: number
}

/**
 * 更新角色数据
 */
export interface UpdateRoleData {
  displayName?: string
  description?: string
  status?: number
  isDefault?: boolean
  dataScope?: number
}

/**
 * 分配角色数据
 */
export interface AssignRoleData {
  userId: string
  roleIds: string[]
}

const requestData = (promise: Promise<any>) => promise.then((res: any) => res?.data?.data)

/**
 * 获取当前用户角色
 */
export const getCurrentPermissions = (): Promise<UserRolesInfo> => {
  return requestData(
    request({
      url: '/api/permission/current',
      method: 'get'
    })
  )
}

/**
 * 获取角色列表
 */
export const getRoleList = (params?: { current?: number; size?: number }): Promise<ResponseChain<any> | null> =>
  reqResolve(
    request({
      url: '/api/role/list',
      method: 'get',
      params
    })
  ).reqToast({ showSuccess: false, errorMsg: '获取角色列表失败' })

/**
 * 创建角色
 */
export const createRole = (data: CreateRoleData): Promise<ResponseChain<Role> | null> =>
  reqResolve(
    request({
      url: '/api/role/create',
      method: 'post',
      data
    })
  ).reqToast({ successMsg: '角色创建成功', errorMsg: '角色创建失败' })

/**
 * 更新角色
 */
export const updateRole = (id: string, data: UpdateRoleData): Promise<ResponseChain<Role> | null> =>
  reqResolve(
    request({
      url: `/api/role/update/${id}`,
      method: 'put',
      data
    })
  ).reqToast({ successMsg: '角色更新成功', errorMsg: '角色更新失败' })

/**
 * 删除角色
 */
export const deleteRole = (id: string): Promise<void> => {
  return requestData(
    request({
      url: `/api/role/delete/${id}`,
      method: 'delete'
    })
  )
}

/**
 * 为用户分配角色
 * 返回完整响应体 { code, msg }（与 $accountUpdate 同口径，供 useCrud 的 code===200 判定；
 * 后端为 diff 增量——无变动零写入）。
 * 调用方：账号管理页编辑弹窗（用户-角色分配唯一入口；旧 user-role 穿梭框页已删除 2026-11-19）
 */
export const assignRolesToUser = (data: AssignRoleData): Promise<any> => {
  return request({
    url: '/api/role/assign',
    method: 'post',
    data
  })
}

// getUserRoles（GET /role/user/:userId）已随旧 user-role 页删除（2026-11-19）：
// 编辑弹窗回显走 /api/user/list 批量装配的 user.roles，无需单查接口；
// 后端路由暂保留一个版本，下版本随双轨字段收敛一并下线。

// ===================== 权限码体系配置端（权限体系重建 P2，2026-11-18） =====================

/** 权限树叶子（后端 getPermissionTree 输出；id 为权限点主键，授权保存用） */
export interface PermissionLeaf {
  id: string
  code: string
  name: string
  type: number
  apiBound: boolean
  status: number
  remark?: string | null
}

/** 权限树 type 分组（1 page / 2 section / 3 action / 4 api） */
export interface PermissionTypeGroup {
  type: number
  children: PermissionLeaf[]
}

/** 权限树 module 节点 */
export interface PermissionModuleNode {
  module: string
  name: string
  children: PermissionTypeGroup[]
}

/** 权限点分页列表查询参数 */
export interface PermissionListParams {
  current?: number
  size?: number
  module?: string
  type?: number
  status?: number
  code?: string
}

/** 前端权限清单（permission-manifest.json，Vite 插件产出） */
export interface FrontendPermissionManifest {
  generatedAt?: string
  pages?: Array<{ path: string; code: string; title?: string }>
  sections?: Array<{ code: string; module?: string; file?: string }>
  actions?: Array<{ code: string; module?: string; file?: string }>
}

/** 完整权限树（配置端弹窗） */
export const getPermissionTree = (): Promise<ResponseChain<PermissionModuleNode[]> | null> =>
  reqResolve(
    request({
      url: '/api/permission/tree',
      method: 'get'
    })
  ).reqToast({ showSuccess: false, errorMsg: '获取权限树失败' })

/** 角色已授权 permissionId 集合（弹窗回显） */
export const getRolePermissionIds = (roleId: string): Promise<ResponseChain<{ permissionIds: string[] }> | null> =>
  reqResolve(
    request({
      url: `/api/permission/role/${roleId}`,
      method: 'get'
    })
  ).reqToast({ showSuccess: false, errorMsg: '获取角色权限失败' })

/** 角色授权保存（只提交叶子 permissionId，依赖补齐由后端完成） */
export const putRolePermissions = (roleId: string, permissionIds: string[]): Promise<ResponseChain<null> | null> =>
  reqResolve(
    request({
      url: `/api/permission/role/${roleId}`,
      method: 'put',
      data: { permissionIds }
    })
  ).reqToast({ successMsg: '权限已保存', errorMsg: '权限保存失败' })

/** 同步前端权限清单（permission-manifest.json 全量 upsert） */
export const syncFrontendManifest = (manifest: FrontendPermissionManifest): Promise<ResponseChain<{ created: number; updated: number }> | null> =>
  reqResolve(
    request({
      url: '/api/permission/sync-frontend',
      method: 'post',
      data: manifest
    })
  ).reqToast({ successMsg: '前端清单同步完成', errorMsg: '清单同步失败' })

/** 权限点分页列表（权限点管理页，含停用） */
export const getPermissionList = (params: PermissionListParams): Promise<ResponseChain<any> | null> =>
  reqResolve(
    request({
      url: '/api/permission/list',
      method: 'get',
      params
    })
  ).reqToast({ showSuccess: false, errorMsg: '获取权限点列表失败' })

/** 启用/停用权限点（变更清权限码缓存） */
export const updatePermissionStatus = (id: string, status: 0 | 1): Promise<ResponseChain<null> | null> =>
  reqResolve(
    request({
      url: `/api/permission/${id}/status`,
      method: 'put',
      data: { status }
    })
  ).reqToast({ successMsg: status === 1 ? '权限点已启用' : '权限点已停用', errorMsg: '状态更新失败' })

/** 手工补充权限点（source=manual，module 取码前缀） */
export const createManualPermission = (data: { code: string; name: string; type: number; remark?: string }): Promise<ResponseChain<null> | null> =>
  reqResolve(
    request({
      url: '/api/permission',
      method: 'post',
      data
    })
  ).reqToast({ successMsg: '权限点补充成功', errorMsg: '权限点补充失败' })
