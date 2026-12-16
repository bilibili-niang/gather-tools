---
name: backend-service-dev
description: 后端 Service 层开发规范。Invoke when 用户说"写service"/"业务逻辑"/"service层". 覆盖: Service 类组织、业务方法命名、Repository 调用、错误抛出、事务管理。
---

# backend-service-dev（后端 Service 层规范）

## When to use

- 编写业务逻辑
- 调用 Repository
- 处理业务规则

## When NOT to use

- 仅写接口定义（用 `backend-controller-dev`）
- 仅定义数据类型（用 `backend-dto-dev`）
- 仅写 SQL（用 Repository）

## Source of truth

- `backend/apps/crossPlatformBackend/src/service/UserService/index.ts` — 用户 Service
- `backend/apps/crossPlatformBackend/src/service/PermissionService/index.ts` — 权限 Service

## Service 职责

- **处理业务逻辑**：数据转换、业务规则校验
- **编排 Repository**：调用数据访问层
- **抛出业务错误**：用 `throw new Error()` 而非直接返回错误码

```typescript
// ❌ Service 不应该这样
async createUser(data: CreateUserData) {
  if (!data.password) {
    return { success: false, error: '密码不能为空' }
  }
  // ...
}

// ✅ Service 应该这样
async create(data: CreateUserData) {
  if (!data.password) {
    throw new Error('密码不能为空')
  }
  // ...
}
```

## Service 类组织

```typescript
/**
 * 用户 Service
 * 处理用户相关的业务逻辑
 */
export class UserService {
  /**
   * 创建用户
   * @param userData 用户数据
   * @returns 创建的用户
   * @throws Error 密码为空时抛出
   */
  async create(userData: CreateUserData) {
    // 1. 业务规则校验
    if (!userData.password) {
      throw new Error('密码不能为空')
    }

    // 2. 业务规则：管理员状态必须为 1
    let status = userData.status
    if (userData.isAdmin === true || userData.isAdmin === 1) {
      status = 1
    }

    // 3. 调用 Repository
    return await userRepository.create({
      ...userData,
      status
    })
  }

  /**
   * 获取用户列表
   * @param current 当前页
   * @param size 每页大小
   */
  async getUserList(current: number, size: number) {
    return await userRepository.findUserList(current, size)
  }
}

// 单例导出
export const userService = new UserService()
```

## 方法命名规范

| 操作 | 方法命名 | 示例 |
|------|----------|------|
| 创建 | `createXxx` | `createUser` |
| 查询单个 | `getXxx` / `findXxxById` | `getUserById` |
| 查询列表 | `getXxxList` / `findXxxs` | `getUserList` |
| 更新 | `updateXxx` | `updateUser` |
| 删除 | `deleteXxx` | `deleteUser` |
| 检查存在 | `checkXxxExists` | `checkUserExists` |
| 业务判断 | `hasXxx` / `isXxx` | `hasPermission`, `isAdmin` |

## 调用 Repository

```typescript
// ✅ 单个查询
const user = await userRepository.findById(id)

// ✅ 列表查询
const result = await userRepository.findUserList(current, size)

// ✅ 条件查询
const criteria: FindUserCriteria = {}
if (userName) criteria.userName = userName
const users = await userRepository.findByCriteria(criteria)

// ✅ 创建
const newUser = await userRepository.create(data)

// ✅ 更新
await userRepository.update(id, data)

// ✅ 删除
const deleted = await userRepository.deleteById(id)
```

## 业务规则处理

```typescript
async create(data: CreateRoleData) {
  // 1. 唯一性检查
  const existing = await roleRepository.findByName(data.name)
  if (existing) {
    throw new Error(`角色 ${data.name} 已存在`)
  }

  // 2. 创建角色
  const role = await roleRepository.create({...})

  // 3. 关联处理
  if (data.permissionIds && data.permissionIds.length > 0) {
    await rolePermissionRepository.batchCreate(role.id, data.permissionIds)
  }

  return role
}
```

## 返回值规范

```typescript
// ✅ 返回数据
async getUserById(id: string): Promise<User | null> {
  return await userRepository.findById(id)
}

// ✅ 返回布尔
async checkUserExists(id: string): Promise<boolean> {
  const user = await userRepository.findById(id)
  return !!user
}

// ✅ 返回数字（影响行数）
async deleteUser(id: string): Promise<number> {
  return await userRepository.deleteById(id)
}

// ✅ 返回分页结果
async getUserList(current: number, size: number) {
  return await userRepository.findUserList(current, size)
}
```

## Service 间调用

```typescript
// 在 UserService 中调用 PermissionService
import { permissionService } from './PermissionService'

async login(credentials: LoginCredentials) {
  // ... 验证逻辑 ...

  // 获取用户权限
  const permissions = await permissionService.getUserPermissions(user.id)

  return { token, userInfo, permissions }
}
```

## 文件结构

```
service/
├── UserService/
│   └── index.ts
├── PermissionService/
│   └── index.ts
└── tool/
    └── index.ts
```

## Checklist

- [ ] Service 类放在 `service/模块名/index.ts`
- [ ] 导出单例：`export const userService = new UserService()`
- [ ] 业务错误用 `throw new Error()`
- [ ] 调用 Repository 而非直接写 SQL
- [ ] 方法有 JSDoc 注释
- [ ] 唯一性检查在 Service 层
- [ ] 禁止在 Service 层返回 HTTP 响应

## 真实范例

### ✅ 好例

- [backend/apps/crossPlatformBackend/src/service/UserService/index.ts](file:///Z:/notebook/apiTemp/backend/apps/crossPlatformBackend/src/service/UserService/index.ts) — 完整 Service 示例
- [backend/apps/crossPlatformBackend/src/service/PermissionService/index.ts](file:///Z:/notebook/apiTemp/backend/apps/crossPlatformBackend/src/service/PermissionService/index.ts) — 复杂的权限 Service

### ❌ 反例

```typescript
// ❌ 错误：在 Service 返回 HTTP 响应
async create(ctx: Context) {
  ctx.body = { success: true }  // ❌ 这是 Controller 的活
}

// ❌ 错误：在 Service 写 SQL
async getUser(id: string) {
  const user = await sequelize.query('SELECT * FROM users WHERE id = ?')
  return user
}

// ❌ 错误：没有业务规则
async create(data: CreateUserData) {
  return await userRepository.create(data)  // ❌ 缺少校验
}
```

## 常见错误

| 错误 | 修复 |
|------|------|
| Service 返回 ctx.body | 改在 Controller 处理 |
| 直接写 SQL | 用 Repository |
| 业务错误静默处理 | 用 `throw new Error()` |
| 没有 JSDoc 注释 | 加方法注释和参数说明 |
