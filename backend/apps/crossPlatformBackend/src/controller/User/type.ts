import { z } from 'koa-swagger-decorator'
import { commonResponse, paginationData } from '@/controller/common'

// 用户列表项
const UserItem = z.object({
  id: z.union([z.string(), z.number()]),
  userName: z.string().optional(),
  avatar: z.string().optional().nullable(),
  phoneNumber: z.string().optional().nullable(),
  email: z.string().optional().nullable(),
  gender: z.string().optional().nullable(),
  status: z.number().optional(),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
  // 用户已分配角色（需求 §8.1：表格角色列渲染用；service 批量装配防 N+1）
  roles: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        displayName: z.string().optional(),
        status: z.number().optional()
      })
    )
    .optional()
})

// 创建用户请求
const CreateUserReq = z.object({
  userName: z.string().nonempty(),
  password: z.string().nonempty(),
  phoneNumber: z.string()
    .regex(/^1[3-9]\d{9}$/, '手机号格式不正确，必须是11位数字且以1开头')
    .optional(),
})

// 用户登录请求
export const LoginReq = z.object({
  userName: z.string().nonempty().optional().describe('用户名'),
  phoneNumber: z.string().nonempty().optional().describe('手机号'),
  account: z.string().nonempty().optional().describe('账号（用户名或手机号）'),
  password: z.string().nonempty().describe('密码'),
})
export type ILoginReq = z.infer<typeof LoginReq>

// 注册请求
export const RegisterReq = z.object({
  userName: z.string().min(2, '用户名需2-10位').max(10, '用户名需2-10位').describe('用户名'),
  email: z.string().email('邮箱格式不正确').describe('邮箱'),
  password: z.string().min(6, '密码长度需6-20位').max(20, '密码长度需6-20位').describe('密码'),
})
export type IRegisterReq = z.infer<typeof RegisterReq>

// 更新用户状态请求
export const UpdateStatusReq = z.object({
  id: z.string().nonempty('用户ID不能为空').describe('用户ID'),
  status: z.union([z.literal(0), z.literal(1)]).describe('状态：0禁用 1启用'),
})
export type IUpdateStatusReq = z.infer<typeof UpdateStatusReq>

// 更新用户信息请求
export const UpdateUserReq = z.object({
  userName: z.string().min(2).max(10).optional().describe('用户名'),
  email: z.string().email().optional().describe('邮箱'),
  phoneNumber: z.string().regex(/^1[3-9]\d{9}$/).optional().describe('手机号'),
  avatar: z.string().optional().describe('头像URL'),
})
export type IUpdateUserReq = z.infer<typeof UpdateUserReq>

// ChangeRoleReq 已删除（2026-11-19 双轨收敛 §8.2）：PUT /user/role/:id 接口下线，
// 用户-角色分配唯一入口 = POST /role/assign

// 重置密码请求
export const ResetPasswordReq = z.object({
  password: z.string().min(6, '密码长度需6-20位').max(20, '密码长度需6-20位').describe('新密码'),
})
export type IResetPasswordReq = z.infer<typeof ResetPasswordReq>

// 自行修改密码请求（需校验旧密码）
export const ChangeOwnPasswordReq = z.object({
  oldPassword: z.string().nonempty('当前密码不能为空').describe('当前密码'),
  newPassword: z.string().min(6, '新密码长度需6-20位').max(20, '新密码长度需6-20位').describe('新密码'),
})
export type IChangeOwnPasswordReq = z.infer<typeof ChangeOwnPasswordReq>

// 删除用户 query
export const DeleteUserQuery = z.object({
  id: z.string().nonempty()
})
export type IDeleteUserQuery = z.infer<typeof DeleteUserQuery>

// 类型推断（放在最后，避免 export { } 块位置问题）
export type ICreateUserReq = z.infer<typeof CreateUserReq>

// 响应类型
const CreateUserRes = commonResponse({
  data: z.object({
    id: z.number(),
    userName: z.string(),
    createdAt: z.string(),
    updatedAt: z.string()
  })
})
// 用户列表响应：分页净版契约（2026-11-19 P0 拆虚假契约——原手写 10 字段含 MyBatis 冗余，
// 运行时 controller 实拼 5 字段，文档-行为矛盾；getUserList 走并行分页手拼带 pages）
const UserListRes = commonResponse({
  data: paginationData(UserItem, true)
})
const UserLoginRes = commonResponse({
  data: z.object({
    token: z.string(),
    userInfo: z.object({
      id: z.union([z.string(), z.number()]),
      userName: z.string().optional(),
      avatar: z.string().optional().nullable(),
      phoneNumber: z.string().optional().nullable(),
      email: z.string().optional().nullable(),
      gender: z.string().optional().nullable(),
      status: z.number().optional(),
      createdAt: z.string().optional(),
      updatedAt: z.string().optional()
    }),
    // 2026-11-19 P2 补漏：service login 实返 roles/needChangePassword（UserService:130-137），
    // 原文档 schema 漏声明——文档-运行时脱节修复
    roles: z.array(z.string()).describe('用户角色名列表（角色制权限模型）'),
    needChangePassword: z.boolean().optional().describe('true=md5 旧密码登录，需强制改密（bcrypt 升级）')
  })
})
const DeleteUserRes = z.object({ id: z.string() })
const UserDetailRes = commonResponse({ data: UserItem })
const RegisterRes = commonResponse({
  data: z.object({
    id: z.union([z.string(), z.number()]),
    userName: z.string(),
    email: z.string(),
  })
})
const UpdateStatusRes = commonResponse({ data: z.null() })
const UpdateUserRes = commonResponse({ data: UserItem })
const ResetPasswordRes = commonResponse({ data: z.null() })
const ChangeOwnPasswordRes = commonResponse({ data: z.null() })
const UnbindGithubRes = commonResponse({ data: z.null() })
export type ICreateUserRes = z.infer<typeof CreateUserRes>

// 统一导出
export {
  CreateUserRes,
  CreateUserReq,
  DeleteUserRes,
  UserLoginRes,
  UserListRes,
  RegisterRes,
  UserDetailRes,
  UpdateStatusRes,
  UpdateUserRes,
  ResetPasswordRes,
  ChangeOwnPasswordRes,
  UnbindGithubRes,
}
