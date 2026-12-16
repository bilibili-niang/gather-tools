---
name: backend-dto-dev
description: 后端 DTO 定义与 Zod 验证规范。Invoke when 用户说"写DTO"/"定义类型"/"请求体验证"/"响应类型". 覆盖: Zod schema 定义、类型推导、Request/Response 类型、字段验证规则。
---

# backend-dto-dev（后端 DTO 定义规范）

## When to use

- 新增/修改接口请求参数
- 定义响应类型
- 使用 Zod 做参数校验

## When NOT to use

- 仅写 Service 逻辑（用 `backend-service-dev`）
- 仅改 Controller 路由（用 `backend-controller-dev`）

## Source of truth

- `backend/apps/crossPlatformBackend/src/controller/Role/type.ts` — DTO 定义示例
- `backend/apps/crossPlatformBackend/src/utils/response.ts` — 响应类型

## DTO 文件位置

```
controller/
├── User/
│   ├── index.ts    # Controller 类
│   └── type.ts     # DTO 类型定义
```

## Zod Schema 定义规范

### 基础类型

```typescript
import { z } from 'koa-swagger-decorator'

// 字符串类型
z.string()
z.string().min(1)                    // 必填，最小1字符
z.string().min(1).max(100)          // 长度限制
z.string().optional()               // 可选
z.string().default('xxx')           // 默认值

// 数字类型
z.number()
z.number().int()                    // 整数
z.number().min(0)                   // 最小值

// 布尔类型
z.boolean()
z.boolean().default(true)

// 数组类型
z.array(z.string())
z.array(z.string()).optional()

// 枚举类型
z.enum(['active', 'inactive'])

// 允许多种类型
z.union([z.string(), z.number()])
```

### 分页参数

```typescript
import { normalizePositiveInt } from '@behind/common'

// 列表查询参数
export const paginationQuery = (params?: object) => {
  return z.object({
    size: z.coerce.number().default(10).transform(v => normalizePositiveInt(v, 10)),
    page: z.coerce.number().default(1).transform(v => normalizePositiveInt(v, 1)),
    current: z.coerce.number().optional()  // 兼容 current/size
  })
}
```

### 通用验证规则

```typescript
// ✅ 好的验证
export const CreateUserReq = z.object({
  userName: z.string().min(1, '用户名不能为空').max(50),
  password: z.string().min(6, '密码至少6位').max(100),
  phoneNumber: z.string().regex(/^1[3-9]\d{9}$/, '手机号格式不正确').optional(),
  email: z.string().email('邮箱格式不正确').optional(),
  status: z.number().default(1)
})

// ✅ 有默认值
export const CreateRoleReq = z.object({
  name: z.string().min(1).max(50),
  displayName: z.string().min(1).max(100),
  description: z.string().max(255).optional(),
  status: z.number().default(1),        // 默认启用
  isDefault: z.boolean().default(false),
  permissionIds: z.array(z.string()).optional()
})

// ✅ 条件必填
export const UpdateUserReq = z.object({
  userName: z.string().optional(),
  phoneNumber: z.string().optional(),
  email: z.string().optional(),
  // 用 .nullable() 表示可以传 null 清除字段
  avatar: z.string().nullable().optional()
})
```

### 创建/更新分离

```typescript
// 创建请求（必填字段）
export const CreateRoleReq = z.object({
  name: z.string().min(1),
  displayName: z.string().min(1),
  status: z.number().default(1)
})

// 更新请求（全部可选）
export const UpdateRoleReq = z.object({
  name: z.string().optional(),
  displayName: z.string().optional(),
  status: z.number().optional()
})
```

## 类型导出

```typescript
// 推断 TypeScript 类型
export type ICreateUserReq = z.infer<typeof CreateUserReq>
export type IUpdateUserReq = z.infer<typeof UpdateUserReq>
export type IUserListQuery = z.infer<typeof UserListQuery>

// 响应类型
export interface CreateUserRes {
  code: number
  success: boolean
  msg: string
  data: IUser
}
```

## 在 Controller 中使用

```typescript
import { body, routeConfig, responses } from 'koa-swagger-decorator'
import { CreateUserReq, ICreateUserReq } from './type'
import { successResponse } from '@/utils/response'

class UserController {
  @routeConfig({
    method: 'post',
    path: '/user/create',
    summary: '创建用户',
    tags: ['用户']
  })
  @body(CreateUserReq)
  async CreateUser(ctx: Context, args: ParsedArgs<ICreateUserReq>) {
    const data = args.body  // 类型安全
    const res = await userService.create(data)
    ctx.body = successResponse(res, '创建用户成功')
  }
}
```

## 常见验证场景

| 场景 | 写法 |
|------|------|
| 必填字符串 | `z.string().min(1)` |
| 可选字符串 | `z.string().optional()` |
| 手机号 | `z.string().regex(/^1[3-9]\d{9}$/)` |
| 邮箱 | `z.string().email()` |
| 数字 | `z.number().min(0)` |
| 分页 | `z.coerce.number().default(10)` |
| 布尔 | `z.boolean().default(true)` |
| 枚举 | `z.enum(['A', 'B', 'C'])` |
| ID 主键 | `z.string().min(1)` 或 `z.number().int().positive()` |

## Checklist

- [ ] DTO 放在 controller/模块名/type.ts
- [ ] 创建和更新 DTO 分离
- [ ] 必填字段用 `.min(1)` 验证
- [ ] 可选字段用 `.optional()`
- [ ] 有默认值用 `.default()`
- [ ] 导出 TypeScript 类型 `Ixxx`
- [ ] Controller 中使用 `@body(DtoSchema)`

## 真实范例

### ✅ 好例

- [backend/apps/crossPlatformBackend/src/controller/Role/type.ts](file:///Z:/notebook/apiTemp/backend/apps/crossPlatformBackend/src/controller/Role/type.ts) — 完整的 DTO 定义

### ❌ 反例

```typescript
// ❌ 错误：没有验证
export const CreateUserReq = z.object({
  userName: z.string(),  // 缺少长度限制
  password: z.any()       // 用 any 太宽泛
})

// ❌ 错误：没有导出类型
export const CreateUserReq = z.object({...})
// 应该：
export const CreateUserReq = z.object({...})
export type ICreateUserReq = z.infer<typeof CreateUserReq>
```

## 常见错误

| 错误 | 修复 |
|------|------|
| 必填字段没有 `.min(1)` | 加验证 |
| `.optional()` 后还用 `.default()` | 去掉 default |
| 用 `z.any()` | 用具体类型 |
| 没有导出 TypeScript 类型 | 加 `export type Ixxx = z.infer<typeof Xxx>` |
