/**
 * 权限域契约（前后端单一真源——码值常量 + 四级粒度类型）
 *
 * 背景（2026-11-19 P2 批次）：11-18 权限重建引入 page/section/action/api 四级粒度，
 * 码空间存在三个互相矛盾的数字（前端 manifest 172 码自动派生 / 后端 permMust 在用 1 码 /
 * 前端 routeMeta 显式声明 4 码），渐进切换策略下暂时无害，但缺机器对账。
 * 本文件收敛「显式声明」的码值；自动派生码（manifest 域:页 格式）由
 * permission-manifest-reconcile 测试对账（report 模式）。
 *
 * 纪律：权限判定机制本身不解耦（后端 permMust 强制鉴权 vs 前端 hasPermission UI 显隐，
 * 职责不同）——仅共享码值字面值。
 */

/** 权限码命名基准（显式声明码；manifest 自动派生码为 `域:页` 格式与此约定一致） */
export const PERMISSION_CODES = {
  /** 权限管理域五接口（controller/Permission 全部 permMust 挂此码） */
  PERMISSION_MANAGE: 'permission:manage',
  /** 权限域页面级显式声明码（routeMeta permission:） */
  PERMISSION_ACCOUNT: 'permission:account',
  PERMISSION_LIST: 'permission:list',
  PERMISSION_ROLE: 'permission:role',
  /** 装修系统页面列表 */
  DECORATION_SYSTEMPAGE_LIST: 'decoration:systempage-list'
} as const

export type PermissionCode = (typeof PERMISSION_CODES)[keyof typeof PERMISSION_CODES]

/** 权限粒度四级（数据库 permission.type 1/2/3/4） */
export const PERMISSION_TYPES = {
  PAGE: 1,
  SECTION: 2,
  ACTION: 3,
  API: 4
} as const

export type PermissionType = (typeof PERMISSION_TYPES)[keyof typeof PERMISSION_TYPES]
