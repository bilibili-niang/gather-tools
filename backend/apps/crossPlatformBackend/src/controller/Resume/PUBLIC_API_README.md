# 公开简历接口安全说明

> 创建日期：2026-06-23
> 适用范围：`PublicController.ts` + `ResumePublicListRes` / `ResumePublicDetailRes` DTO + `ResumeRepository.findPublicList` / `findPublicById`
> 关联文档：
> - `.docs/06-23/SEO主动推送URL索引功能需求.md` §6.2 公开数据接口
> - `.docs/06-23/SEO主动推送URL索引Phase4实施记录.md` §5.1 后端公开接口的安全策略

---

## ⚠️ 0. 安全风险（必读，置顶）

### 0.1 当前状态（2026-11-12 复核更新）

- **resume 表已含 `isPublic` 字段**（ALTER TABLE 已执行，见 `schema/resume/index.ts`）
- `ResumeRepository.findPublicList` / `findPublicById` 已按 `where: { isPublic: 1 }` 过滤
- 残余限制: 请求体不含 `isPublic` 字段且 zod 会 strip 未知键，当前**无 API 可置 1**（需直连库改数或后续补公开开关接口）；开关打开时公开列表为空，而非泄露私密简历

### 0.2 启用后的潜在风险

| 风险 | 影响 | 应对 |
|------|------|------|
| 任何人都能查所有未删除简历 | 用户私密简历公网泄露 | 启用前**必须**升级 schema 并改 Repository |
| 爬虫/SSG 钩子高频调用 | 触发 DB 性能问题 | 在网关层加限流（待办） |
| 错误码泄露存在性 | 攻击者可枚举 ID | 已统一 404："简历不存在或未公开"（详见 §3.2） |
| env 开关误开 | 生产事故 | 默认 `false`，打开需 ops 评审 + 邮件留痕 |

### 0.3 生产环境严禁打开开关

除非以下条件**全部满足**：

1. `resume` 表已加 `isPublic` 字段（ALTER TABLE 已执行）
2. `ResumeRepository.findPublicList` / `findPublicById` 内部已改为 `where: { isPublic: 1 }`
3. 已评估安全风险（含法务/合规/产品确认）

否则**禁止**将 `RESUME_PUBLIC_V2_ENABLED` 设为 `true`。

---

## 1. 接口列表

| Method | Path | 鉴权 | 用途 | 启用条件 |
|--------|------|------|------|---------|
| GET | `/resume/public-list?limit=N` | 无 | 公开简历列表（SSG 用） | `RESUME_PUBLIC_V2_ENABLED=true` |
| GET | `/resume/public-detail/:id` | 无 | 公开简历详情（SSG 用，预留） | `RESUME_PUBLIC_V2_ENABLED=true` |

### 1.1 公开列表

**请求 Query**

| 参数 | 类型 | 默认 | 范围 | 说明 |
|------|------|------|------|------|
| `limit` | int | 1000 | [1, 5000] | 返回上限 |

**响应**（启用时）

```json
{
  "code": 0,
  "success": true,
  "msg": "查询成功",
  "data": {
    "records": [
      {
        "id": "123",
        "title": "高级前端工程师简历",
        "img": "https://cdn.../cover.jpg",
        "updatedAt": "2026-06-22T15:30:00.000Z"
      }
    ],
    "total": 256
  }
}
```

**响应**（未启用时）

```json
{
  "code": 503,
  "success": false,
  "msg": "公开接口未启用。需 RESUME_PUBLIC_V2_ENABLED=true 且 resume 表加 isPublic 字段",
  "data": null
}
```

### 1.2 公开详情

**URL 参数**

| 参数 | 类型 | 必填 | 说明 |
|------|------|------|------|
| `id` | string | 是 | 简历 ID |

**响应**

| HTTP | code | msg | 含义 |
|------|------|-----|------|
| 200 | 0 | 查询成功 | 简历存在且 `isPublic=1`（2026-11-12 复核: 已有过滤） |
| 400 | 400 | 缺少简历ID参数 | 路径参数缺失 |
| 404 | 404 | 简历不存在或未公开 | 不区分 "不存在" 与 "未公开"，避免枚举 ID |
| 500 | 500 | 查询失败 | DB 异常 |
| 503 | 503 | 公开接口未启用 | env 开关未打开 |

---

## 2. 启用步骤（schema 升级后）

> ✅ 2026-11-12 复核: `isPublic` 字段与 Repository 过滤**均已完成**，以下步骤为历史记录，仅新增字段时参考。

### 2.1 Step 1: Schema 迁移

```sql
-- MySQL 示例
ALTER TABLE resume
ADD COLUMN isPublic TINYINT DEFAULT 0
COMMENT '是否公开：1公开 0私密';

-- 历史数据默认全部私密
-- 管理员审核后逐条改为 1
UPDATE resume SET isPublic = 1 WHERE id IN (?, ?, ?);
```

### 2.2 Step 2: 更新 Sequelize Model

修改 `src/schema/resume/index.ts`：

```typescript
@Column({
  type: DataType.TINYINT,
  allowNull: false,
  defaultValue: 0,
  comment: '是否公开：1公开 0私密'
})
declare isPublic: number
```

### 2.3 Step 3: 修改 Repository

修改 `src/repository/ResumeRepository.ts`：

```typescript
// findPublicList
const records = await this.model.findAll({
  attributes: ['id', 'title', 'img', 'updatedAt'],
  where: { isPublic: 1 },  // ← 取消 TODO 注释
  limit,
  order: [['updatedAt', 'DESC']]
})

// findPublicById
const record = await this.model.findOne({ where: { id, isPublic: 1 } })  // ← 取消 TODO 注释
```

### 2.4 Step 4: 设置环境变量

```bash
# .env.production
RESUME_PUBLIC_V2_ENABLED=true
```

### 2.5 Step 5: 验证

```bash
# 启动后端
pnpm adminBackend:dev

# curl 验证
curl http://localhost:30033/api/resume/public-list?limit=10
# 预期：仅返回 isPublic=1 的简历

curl http://localhost:30033/api/resume/public-detail/<isPublic=1 的id>
# 预期：200 + 简历详情

curl http://localhost:30033/api/resume/public-detail/<isPublic=0 的id>
# 预期：404 "简历不存在或未公开"（与不存在无法区分）
```

---

## 3. 设计细节

### 3.1 Env 守卫（兜底安全）

```typescript
if (process.env.RESUME_PUBLIC_V2_ENABLED !== 'true') {
  ctx.body = ctxBody({
    success: false,
    code: 503,
    msg: '公开接口未启用...',
    data: null
  })
  return
}
```

- 默认 `false`（即使 env 未设置也返 503）
- 必须**显式**设为 `'true'`（字符串）才启用
- 重启后端进程才会生效（env 不会热更新）

### 3.2 错误码统一 404（防枚举）

公开详情的 "不存在" 与 "未公开" 统一返 404 + `msg: '简历不存在或未公开'`，避免攻击者通过枚举 ID 判断哪些 ID 存在。

### 3.3 路由隔离

公开接口走独立 router（`src/router/resume-public/index.ts`），不挂在已有的 `/api/resume` 业务路由下：

- 业务路由挂 JWT 中间件（`jwtMust`）
- 公开接口**不挂**任何中间件
- 后续若公开接口加更多（如 `/api/template/public-list`），可扩展为 `router/public/*`

### 3.4 字段限制

列表接口只返回基础字段（`id / title / img / updatedAt`），不返回：

- `userId`（用户系统内部 ID，泄露用户数）
- `data`（简历原始内容，详情页才返回）
- 任何 PII（phone / email 等，**当前 schema 也没有这些字段**）

---

## 4. 单元测试建议

> 路径建议：`.test/backend/crossPlatformBackend/controller/ResumePublicController.test.ts`

| 测试用例 | 期望 | 优先级 |
|---------|------|--------|
| `RESUME_PUBLIC_V2_ENABLED` 未设置时调 `/public-list` | 503 | 高 |
| `RESUME_PUBLIC_V2_ENABLED=false` 时调 `/public-list` | 503 | 高 |
| `RESUME_PUBLIC_V2_ENABLED=true` 时调 `/public-list`（mock Repository） | 200 + records | 高 |
| `limit=0` | clamp 到 1 | 中 |
| `limit=10000` | clamp 到 5000 | 中 |
| 公开详情 id 缺失 | 400 | 中 |
| 公开详情 id 不存在 | 404（不区分 "不存在" 与 "未公开"） | 高 |
| Repository 抛异常 | 500 + error.message | 中 |
| Schema 升级后，`isPublic=0` 的 id 调公开详情 | 404 | 升级后必加 |

---

## 5. 关联文档

| 文档 | 用途 |
|------|------|
| `.docs/06-23/SEO主动推送URL索引功能需求.md` §6.2 | 需求来源（公开数据接口） |
| `.docs/06-23/SEO主动推送URL索引Phase4实施记录.md` §5.1 | Phase 4 实施记录 |
| `skills/backend-controller-dev/SKILL.md` | Controller 写法规范 |
| `skills/backend-dto-dev/SKILL.md` | DTO / Zod schema 规范 |
| `skills/backend-response-contract/SKILL.md` | 统一响应协议 |

---

## 6. 变更日志

| 日期 | 变更 | 作者 |
|------|------|------|
| 2026-06-23 | 初始创建（Phase 4 B 方案降级实现） | AI（CC） |

---

> 文档结束。
> 启用前请完整阅读 §0 安全风险章节，并确认 §2 启用步骤全部完成。