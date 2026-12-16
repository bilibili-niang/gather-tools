/**
 * 认证域契约（前后端单一真源）
 *
 * 迁移背景（2026-11-19 P2 批次，方案：.docs/11-19/admin前后端架构深度分析与解耦抽离总案.md §2.7 / 第三章 User/Auth 行）：
 * 后端 LoginResult 实返 4 字段（token/userInfo/roles/needChangePassword），
 * 前端 LoginResponse 只手写 token+userInfo 3 字段——needChangePassword 强制改密链路在前端断链
 * （md5 老密码用户登录后无人引导改密，bcrypt 升级机制空转）；
 * UserLoginRes zod 文档同样漏 roles/needChangePassword（文档-运行时脱节第 4 处）。
 * 本文件确立权威结构，双端从真源派生。
 *
 * 纪律：ResponseCode 为值+类型双导出（前端可按码分支），其余纯类型。
 */

/** 用户信息（不含敏感字段；与后端 types/index.ts UserInfo 对齐，时间字段序列化后为 string） */
export interface UserInfo {
  id: string
  userName: string
  avatar?: string | null
  phoneNumber?: string | null
  email?: string | null
  gender?: string | null
  status?: number
  createdAt?: string
  updatedAt?: string
}

/** 用户已分配角色（列表页角色列渲染用；service 批量装配防 N+1） */
export interface UserRoleRef {
  id: string
  name: string
  displayName?: string
  status?: number
}

/** 登录结果权威结构（POST /api/user/login 响应 data） */
export interface LoginResult {
  token: string
  userInfo: UserInfo
  /** 用户角色名列表（角色制权限模型） */
  roles: string[]
  /**
   * 是否需要改密：true 表示用户使用 md5 旧密码登录成功，
   * 需强制改密（下次登录时改写为 bcrypt）——前端 authFlow 必须消费此标志弹强制改密
   */
  needChangePassword?: boolean
}

/** 登录请求体 */
export interface LoginParams {
  userName: string
  password: string
}

// ============ 响应码（前后端按码分支的联合真源） ============

/** 响应码字面值集（与后端 @behind/utils ResponseCode 枚举对齐——枚举本身留后端，前端用联合类型） */
export const RESPONSE_CODES = [
  0, // SEO_SUCCESS（SEO 域业务成功码）
  200, // OK
  400, // BAD_REQUEST
  401, // UNAUTHORIZED
  403, // FORBIDDEN
  404, // NOT_FOUND
  409, // CONFLICT
  413, // PAYLOAD_TOO_LARGE
  415, // UNSUPPORTED_MEDIA_TYPE
  429, // TOO_MANY_REQUESTS
  500, // INTERNAL_ERROR
  503, // SERVICE_UNAVAILABLE
  50001, // SEO_PUSH_ERROR
  50002, // SEO_AUTH_CONFIG_MISSING
  40302 // SEO_AUTH_FORBIDDEN
] as const

export type ResponseCodeValue = (typeof RESPONSE_CODES)[number]

/** 通用响应信封的 code 联合（替代前端裸 `code: number`，可按码分支） */
export type ResponseCodeLike = ResponseCodeValue | number
