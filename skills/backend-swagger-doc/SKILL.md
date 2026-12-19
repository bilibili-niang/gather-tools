---
name: backend-swagger-doc
description: Swagger API 文档编写规范。Invoke when 用户说"swagger"/"接口文档"/"tags分组"/"api文档". 覆盖: routeConfig tags/summary/description、@responses 响应类型、参数说明与公开仓库脱敏。
---

# backend-swagger-doc（Swagger API 文档规范）

## When to use

- 新增接口时编写 Swagger 文档
- 检查 Swagger 页面显示效果
- 规范接口命名和分组

## When NOT to use

- 仅改代码逻辑（用 `backend-controller-dev`）
- 仅定义类型（用 `backend-dto-dev`）

## Source of truth

- `backend/apps/crossPlatformBackend/src/controller/` — 参考项目
- `backend/apps/crossPlatformBackend/src/controller/User/index.ts` — 用户接口

## 公开仓库脱敏要求

Swagger 描述、参数说明和响应示例会随仓库公开，禁止写入：

- 真实账号、密码、token、API Key、secret；
- 内部服务器地址、数据库连接串、私人机器路径；
- 测试账号口令组合、个人联系方式、用户资料；
- 真实请求头中的认证值。

示例只写字段名、类型、约束和公开接口路径；需要演示账号时使用 `<本地测试账号>`、`<本地测试密码>` 占位符。

## 核心概念

Swagger 文档通过 `@routeConfig` 装饰器生成，访问 `/swagger-html` 查看。

## routeConfig 完整配置

```typescript
@routeConfig({
  method: 'post',
  path: '/user/create',
  summary: '创建用户',           // 简短描述（必填）
  tags: ['用户'],              // 分组标签（必填）
  description: '详细说明...',    // 详细描述（可选）
  request: {                    // 请求参数（可选）
    headers: headerParams(),    // Header 参数
    query: querySchema,         // Query 参数
    body: bodySchema            // Body 参数（用 @body 装饰器）
  }
})
@body(CreateUserReq)           // Body 验证（自动生成文档）
@responses(CreateUserRes)       // 响应类型（可选）
async CreateUser(ctx: Context) {
  // ...
}
```

## tags 分组规范

### tags 命名原则

| 业务域 | tags | Swagger 显示 |
|--------|------|-------------|
| 用户管理 | `用户` | 用户 |
| 角色管理 | `角色管理` | 角色管理 |
| 权限管理 | `权限管理` | 权限管理 |
| 菜单管理 | `菜单管理` | 菜单管理 |
| 文件检索 | `files` | files |
| 工具类 | `tools` | tools |
| 通知类 | `notifications` | notifications |

### 多 tags 场景

```typescript
// 登录接口同时属于"用户"和"登录"分组
@routeConfig({
  method: 'post',
  path: '/user/login',
  summary: '用户登录',
  tags: ['用户', '登录']  // 同时出现在两个分组
})
```

### tags 与 Controller 目录对应

```
controller/
├── User/         → tags: ['用户']
├── Role/         → tags: ['角色管理']
├── Permission/   → tags: ['权限管理']
├── Menu/         → tags: ['菜单管理']
└── common/       → tags: ['通用']
```

## summary 编写规范

### ✅ 好的 summary

```typescript
summary: '创建用户'
summary: '获取用户列表（分页）'
summary: '更新角色信息'
summary: '删除指定用户'
summary: '为用户分配角色'
summary: '获取搜索建议'
```

### ❌ 不好的 summary

```typescript
summary: '接口1'        // 太模糊
summary: 'post请求'      // 没意义
summary: '处理用户数据'  // 不够明确
```

## description 编写规范

description 是可选的，用于补充说明：

```typescript
@routeConfig({
  method: 'get',
  path: '/user/list',
  summary: '获取用户列表',
  description: `
    1. 需要登录后访问
    2. 支持分页查询
    3. 默认按创建时间倒序
  `
})
```

## @responses 响应类型

```typescript
import { responses } from 'koa-swagger-decorator'

// 响应类型定义（放在 type.ts）
export const OkRes = {
  description: '成功响应',
  schema: {
    type: 'object',
    properties: {
      success: { type: 'boolean', example: true },
      msg: { type: 'string', example: '操作成功' }
    }
  }
}

export const UserRes = {
  description: '用户信息',
  schema: {
    type: 'object',
    properties: {
      id: { type: 'string' },
      userName: { type: 'string' },
      avatar: { type: 'string' }
    }
  }
}

// 使用
@responses({ 200: UserRes, 400: ErrorRes })
```

## 参数说明

### Query 参数

```typescript
import { paginationQuery } from '@/controller/common'

@routeConfig({
  method: 'get',
  path: '/user/list',
  summary: '获取用户列表',
  tags: ['用户'],
  request: {
    query: paginationQuery({ keyword: z.string().optional() })
  }
})
```

### Header 参数

```typescript
import { headerParams } from '@/controller/common'

@routeConfig({
  method: 'get',
  path: '/user/info',
  summary: '获取当前用户信息',
  tags: ['用户'],
  request: {
    headers: headerParams()  // 自动包含 Authorization
  }
})
@middlewares([jwtMust])
```

## RESTful 规范

### 路径命名

| 操作 | 方法 | 路径 | summary |
|------|------|------|---------|
| 查询列表 | GET | `/users` | 获取用户列表 |
| 查询单个 | GET | `/users/{id}` | 获取用户详情 |
| 创建 | POST | `/users` | 创建用户 |
| 更新 | PUT | `/users/{id}` | 更新用户 |
| 部分更新 | PATCH | `/users/{id}` | 更新用户部分信息 |
| 删除 | DELETE | `/users/{id}` | 删除用户 |

### 嵌套资源

```typescript
// 获取用户的角色
@routeConfig({ method: 'get', path: '/users/{id}/roles', tags: ['用户'] })

// 为用户分配角色
@routeConfig({ method: 'post', path: '/users/{id}/roles', tags: ['用户'] })

// 获取角色的用户
@routeConfig({ method: 'get', path: '/roles/{id}/users', tags: ['角色管理'] })
```

## 完整示例

```typescript
import { Context } from 'koa'
import { body, routeConfig, responses } from 'koa-swagger-decorator'
import { CreateUserReq } from './type'
import { successResponse, errorResponse } from '@/utils/response'
import { formatError } from '@/utils/error'

class UserController {
  /**
   * 创建用户
   */
  @routeConfig({
    method: 'post',
    path: '/user/create',
    summary: '创建用户',
    tags: ['用户'],
    description: '创建一个新用户，需要提供用户名和密码'
  })
  @body(CreateUserReq)
  async CreateUser(ctx: Context) {
    try {
      const data = ctx.request.body
      const user = await userService.create(data)
      ctx.body = successResponse(user, '创建用户成功')
    } catch (err) {
      const formatted = formatError(err)
      ctx.body = errorResponse(formatted.message, 400)
    }
  }

  /**
   * 获取用户列表
   */
  @routeConfig({
    method: 'get',
    path: '/user/list',
    summary: '获取用户列表（分页）',
    tags: ['用户'],
    description: '分页查询用户列表，支持按用户名搜索'
  })
  async getUserList(ctx: Context) {
    try {
      const { page = 1, size = 10 } = ctx.query
      const result = await userService.getUserList(+page, +size)
      ctx.body = successResponse(result)
    } catch (err) {
      const formatted = formatError(err)
      ctx.body = errorResponse(formatted.message, 500)
    }
  }
}

export { UserController }
```

## 常见错误

| 错误 | 修复 |
|------|------|
| 没有 tags | 加 `tags: ['分组名']` |
| summary 太模糊 | 改成具体描述如 `获取用户列表` |
| tags 不一致 | 统一用中文业务名称 |
| 接口没有分组 | 按 Controller 目录名设置 tags |
| description 缺失 | 复杂接口补充说明 |

## Checklist

- [ ] routeConfig 包含 method、path、summary、tags
- [ ] tags 与 Controller 目录对应
- [ ] summary 用简洁中文描述
- [ ] 复杂接口补充 description
- [ ] 文档无真实账号、口令、token、内部地址或个人信息
- [ ] 接口访问 `/swagger-html` 验证显示效果

## 真实范例

- [backend/apps/crossPlatformBackend/src/controller/User/index.ts](../../backend/apps/crossPlatformBackend/src/controller/User/index.ts) — 完整 Swagger 文档
- [backend/apps/crossPlatformBackend/src/controller/Role/index.ts](../../backend/apps/crossPlatformBackend/src/controller/Role/index.ts) — 角色管理接口
