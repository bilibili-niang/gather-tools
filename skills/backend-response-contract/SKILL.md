---
name: backend-response-contract
description: 后端响应统一契约（code/success/msg/data + 分页字段）。Invoke when 新增/修改 API 响应、添加分页接口、定义 TypeScript Response 类型。前后端共享分页协议，列表组件可一致渲染。
---

# backend-response-contract

## Purpose

统一本仓库后端（`crossPlatformBackend`）的返回结构与通用中间逻辑，避免前后端分页协议不一致、列表组件无法渲染、错误处理分散。

本 skill 同时吸收历史 `koa-api` 项目的规范化经验（该项目已移出仓库，仅存经验引用）：

- 统一响应包装（`code/success/msg/data`）
- 统一错误出口（全局错误处理中间件）
- 统一分页结构（`records/total/current/size`）

## When to use

- 新增/修改后端接口。
- 新增 `useSearchTable` 对接列表接口。
- 修复“接口有数据但前端列表不显示”问题。
- 统一接口错误码、错误信息、日志落库策略。

## Source of truth

- 前端请求类型定义：`admin/packages/core/src/api/request.ts`
- 列表协议实际消费方：`admin/packages/core/src/components/search-table/index.tsx`
- 现有列表示例：`backend/apps/crossPlatformBackend/src/controller/Share/SharePublicController.ts`（list 端点）
- 统一响应工具：`backend/packages/utils/src/response.ts`（`successResponse` / `errorResponse` / `paginationResponse`；后端经 `src/utils/index.ts` 的 `ctxBody` 转出）

## Contract levels

### Level A: SearchTable 列表接口（强约束）

凡是给 `useSearchTable` 使用的接口，返回必须是：

```json
{
  "code": 200,
  "data": {
    "records": [],
    "total": 0,
    "current": 1,
    "size": 20
  },
  "success": true,
  "msg": "查询成功"
}
```

说明：

1. `records/total/current/size` 缺一不可。
2. `current/size` 必须与前端请求页码一致。
3. 即使空数据，也返回 `records: []` 与 `total: 0`。

### Level B: 非列表业务接口（建议约束）

统一返回：

```json
{
  "code": 200,
  "success": true,
  "msg": "操作成功",
  "data": {}
}
```

错误统一：

```json
{
  "code": 500,
  "success": false,
  "msg": "错误信息",
  "data": null
}
```

## Request mapping rules

1. 前端 `useSearchTable` 内部请求参数是 `current/size`。
2. 若后端路由使用 `page/pageSize`，必须在路由层明确映射并兜底默认值。
3. 所有分页查询都应校验并归一化为数字类型。

示例：

```ts
const page = Number(req.query.page || 1)
const pageSize = Number(req.query.pageSize || 20)
```

## Shared backend logic (recommended)

### 1) 响应工具函数（建议抽到 utils）

- `successResponse(data, msg = '操作成功', code = 200)`
- `errorResponse(msg, code = 500, data = null)`
- `paginationResponse(records, total, current, size, msg = '查询成功')`

### 2) 全局错误处理中间件（建议）

- 捕获未处理异常。
- 打日志（含 path/method/params/body）。
- 统一输出 `code/success/msg/data` 结构。

### 3) 参数校验与类型归一化（建议）

- 分页参数、筛选参数在路由层先校验/归一化。
- 服务层只接收干净参数，避免重复判空。

## Do / Don’t

### Do

1. 给 `useSearchTable` 的接口统一返回 `data.records`。
2. 空结果也返回完整分页结构。
3. 错误走统一出口，避免每个路由自行拼装不同错误格式。
4. 在路由层统一做 `page/pageSize` 到内部参数的映射。

### Don’t

1. 不要混用多种列表返回形态（如有时 `files`，有时 `records`）。
2. 不要返回 200 但缺少 `records/total/current/size`。
3. 不要把 SQL 返回对象直接透传给前端。
4. 不要在多个路由里复制粘贴响应模板（应走工具函数）。

## 通用分页查询封装（重点）

后端已封装通用分页查询方法，**推荐直接使用**，无需重复造轮子。

### 核心方法：`BaseSequelizeRepository.pageQuery`

```typescript
import { BaseSequelizeRepository } from './repository/sequelize/base.repository'
import type { PageRequest, PageResult } from './types/pagination'

// Repository 继承 BaseSequelizeRepository
class UserRepository extends BaseSequelizeRepository<User> {
  // 自动继承 pageQuery 方法
}

// Service 中调用
async getUserList(req: PageRequest): Promise<PageResult<User>> {
  return await this.userRepository.pageQuery({
    where: { status: 1 },                    // 基础查询条件
    defaultOrder: [['created_at', 'DESC']],  // 默认排序
    searchFields: ['user_name', 'phone_number'], // 关键词搜索字段
    attributes: { exclude: ['password'] }     // 排除敏感字段
  }, req)
}
```

### 请求/响应类型

```typescript
// 请求（来自前端 useSearchTable）
interface PageRequest {
  current?: number    // 当前页码
  size?: number       // 每页条数
  descs?: string     // 降序字段（snake_case）
  ascs?: string       // 升序字段
  keyword?: string     // 关键词搜索
}

// 响应（直接返回给前端）
interface PageResult<T> {
  records: T[]         // 数据列表
  total: number       // 总数
  size: number        // 每页条数
  current: number     // 当前页
  pages: number       // 总页数
}
```

### 辅助工具函数

| 函数 | 位置 | 作用 |
|------|------|------|
| `normalizePaginationQuery` | `@behind/common` | 归一化分页参数 |
| `buildKeywordWhere` | `types/pagination` | 构建关键词 LIKE WHERE |
| `mergeOrder` | `types/pagination` | 合并排序条件 |

### 文件位置

| 文件 | 说明 |
|------|------|
| `crossPlatformBackend/src/repository/BaseRepository.ts` | 分页查询基座 |
| `@behind/common`（`packages/shared/src/pagination.ts`） | normalizePagination / normalizePositiveInt |

### Controller 直接返回

```typescript
// Admin 后端（crossPlatformBackend）惯用 ctxBody（已从 @/utils 导出 successResponse/errorResponse）
import { ctxBody, ResponseCode } from '@/utils'

@routeConfig({ method: 'get', path: '/user/list', tags: ['用户'] })
async getUserList(ctx: Context) {
  const req = ctx.query as PageRequest
  const result = await userService.getUserList(req)
  ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取列表成功', data: result })
}
```

## Quick checklist before merge

- [ ] 列表接口是否返回 `code + success + msg + data.records/total/current/size`
- [ ] 空数据场景是否结构完整
- [ ] 错误响应是否统一
- [ ] 分页参数是否归一化
- [ ] 前端 `useSearchTable` 能直接消费，无需临时兼容代码
