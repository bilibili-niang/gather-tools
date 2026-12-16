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

/** 权限树叶子节点（§5.3） */
export interface PermissionLeaf {
  /** 权限点主键（配置端弹窗保存 PUT /permission/role/:roleId 的 permissionIds 用） */
  id: string
  code: string
  name: string
  type: number
  /** 该 action 码与某 api 码同码（背后有接口硬拦截） */
  apiBound: boolean
  status: number
  remark?: string | null
}

/** 权限树 type 分组（page/section/action/api） */
export interface PermissionTypeGroup {
  type: number
  children: PermissionLeaf[]
}

/** 权限树 module 节点（纯分组概念，父级不入库授权） */
export interface PermissionModuleNode {
  module: string
  name: string
  children: PermissionTypeGroup[]
}

/** 前端 permission-manifest（Vite 插件产出，§6.1） */
export interface FrontendPermissionManifest {
  pages?: Array<{ path: string; code: string; title?: string }>
  sections?: Array<{ code: string; module?: string; file?: string }>
  actions?: Array<{ code: string; module?: string; file?: string }>
}
