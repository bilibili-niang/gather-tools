---
name: backend-controller-dev
description: 后端 Controller 开发规范。Invoke when 用户说"写接口"/"新增接口"/"controller"/"路由处理". 覆盖: routeConfig 装饰器、tags 分类、错误处理模式、ctx.body 返回规范。
---

# backend-controller-dev（后端 Controller 开发规范）

## When to use

- 新增/修改后端接口
- 创建 Controller 类
- 定义路由配置

## When NOT to use

- 仅改 Service 逻辑（用 `backend-service-dev`）
- 仅定义请求类型（用 `backend-dto-dev`）
- 仅写 Swagger 文档（用 `backend-swagger-doc`）

## Source of truth

- `backend/apps/crossPlatformBackend/src/controller/` — 参考项目
- `backend/apps/crossPlatformBackend/src/controller/User/index.ts` — 用户 Controller 示例
- `backend/apps/crossPlatformBackend/src/controller/Role/index.ts` — 角色 Controller 示例

## Controller 分层职责

```
Router → Controller → Service → Repository
```

- **Controller**：接收请求、调用 Service、返回响应
- **禁止**在 Controller 写 SQL
- **禁止**在 Controller 写业务逻辑

## routeConfig 装饰器规范

### 基础结构

```typescript
@routeConfig({
  method: 'post',        // 'get' | 'post' | 'put' | 'delete' | 'patch'
  path: '/user/create',
  summary: '创建用户',     // 接口简短描述
  tags: ['用户'],         // Swagger 分类标签
  description: '详细描述'  // 可选，详细说明
})
@body(CreateUserReq)      // 请求体验证
@responses(CreateUserRes)  // 响应类型（可选）
async CreateUser(ctx: Context, args: ParsedArgs<ICreateUserReq>) {
  // 业务逻辑
}
```

### tags 分类命名

| 业务域 | tags 命名 | 示例 |
|--------|----------|------|
| 用户管理 | `用户` | `tags: ['用户']` |
| 角色管理 | `角色管理` | `tags: ['角色管理']` |
| 权限管理 | `权限管理` | `tags: ['权限管理']` |
| 文件检索 | `files` | `tags: ['files']` |
| 工具类 | `tools` | `tags: ['tools']` |
| 通知类 | `notifications` | `tags: ['notifications']` |

> **注意**：tags 必须与 controller 目录名对应或语义化命名，Swagger 页面上会按 tags 分组显示。

## 错误处理模式

### 模式一：统一响应工具（推荐）

```typescript
import { successResponse, errorResponse } from '@/utils/response'

async CreateUser(ctx: Context) {
  try {
    const res = await userService.create(args.body)
    ctx.body = successResponse(res, '创建用户成功')
  } catch (err) {
    const formatted = formatError(err)
    ctx.body = errorResponse(formatted.message, 400)
  }
}
```

### 模式二：ctxBody 兼容写法

```typescript
import { ctxBody } from '@/utils'

async CreateUser(ctx: Context, args: ParsedArgs<ICreateUserReq>) {
  try {
    const res = await userService.create(args.body)
    ctx.body = ctxBody({
      success: true,
      code: 200,
      msg: '创建用户成功',
      data: res
    })
  } catch (e: unknown) {
    const error = e as { message?: string }
    ctx.body = ctxBody({
      success: false,
      code: 500,
      msg: error.message || '创建用户失败',
      data: null
    })
  }
}
```

### 响应结构规范

```typescript
// 成功
ctx.body = successResponse(data, '操作成功')

// 失败
ctx.body = errorResponse('错误信息', 400)

// 列表（分页）
ctx.body = paginationResponse(records, total, current, size)
```

## 中间件使用

```typescript
import { jwtMust } from '@/middleware'
import { permissionMust } from '@/middleware/permission'

// 鉴权
@middlewares([jwtMust])

// 权限控制
@middlewares([jwtMust, permissionMust('button:user:create')])
```

## 文件结构

```
controller/
├── User/
│   ├── index.ts      # Controller 类
│   └── type.ts       # DTO 类型定义
├── Role/
│   ├── index.ts
│   └── type.ts
└── common/
    ├── index.ts      # 导出公共类型
    ├── queryType/    # 分页/查询参数
    └── responseType/ # 响应类型
```

## Checklist

- [ ] Controller 只负责接收请求和返回响应
- [ ] routeConfig 包含 method、path、summary、tags
- [ ] tags 与业务域匹配（Swagger 分组）
- [ ] 错误处理用 try-catch + 统一响应
- [ ] 禁止在 Controller 写 SQL
- [ ] 列表接口返回分页结构

## 真实范例

### ✅ 好例

- [backend/apps/crossPlatformBackend/src/controller/User/index.ts](file:///Z:/notebook/apiTemp/backend/apps/crossPlatformBackend/src/controller/User/index.ts) — 完整 Controller 示例
- [backend/apps/crossPlatformBackend/src/controller/Role/index.ts](file:///Z:/notebook/apiTemp/backend/apps/crossPlatformBackend/src/controller/Role/index.ts) — 角色管理 Controller

### ❌ 反例

```typescript
// ❌ 错误：在 Controller 写 SQL
async getUser(ctx: Context) {
  const user = await sequelize.query('SELECT * FROM users WHERE id = ?')
  ctx.body = { success: true, data: user }
}

// ❌ 错误：没有 tags
@routeConfig({ method: 'get', path: '/user', summary: '获取用户' })

// ❌ 错误：响应结构不统一
ctx.body = { data: result }  // 缺少 code/success/msg
```
