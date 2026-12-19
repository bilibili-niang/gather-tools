---
name: requirement-writing
description: 写新功能或新页面的需求文档。Invoke when 用户说"写需求"/"新功能文档"/"PRD"/"需求评审". 输出符合项目文档产出约定与公开仓库脱敏要求的 .docs/<月-日>/<文件名>.md,含背景、目标、范围、用户故事、UI/UX、API 契约、数据模型、边界、风险。
---

# requirement-writing（需求文档书写）

## When to use

- 用户说"写需求"/"新功能文档"/"PRD"
- 准备新功能/新页面前
- 接手他人需求前，整理文档

## When NOT to use

- 纯 bug 修复（不写需求，直接走 `bug-investigation`）
- 需求已存在（用 `requirement-review`）

## Source of truth

- AGENTS.md §11（文档产出约定）
- `skills/docs-convention`（公开仓库隐私红线）
- `skills/requirement-review`（写完后走审查）

## 文档存放

- 路径：项目根 `.docs/<月>-<日>/<文件名>.md`
- 文件名中文
- 例：`.docs/06-15/角色管理功能需求.md`

## 必填章节（按顺序）

### 1. 背景

- 为什么做这个需求？
- 业务痛点 / 用户反馈 / 数据依据
- 1-3 段，不要写"为提升用户体验"这种空话

### 2. 目标

- 1-3 个可衡量的目标
- 例："角色列表加载时间从 3s 降到 1s"
- 例："角色管理操作流程从 5 步降到 3 步"

### 3. 范围

- **包含**：明确做哪些
- **不包含**：明确不做哪些
- **后续**：未来版本可能扩展的（防止 scope creep）

### 4. 用户故事

按角色描述：

```
作为 <角色>
我想要 <功能>
以便 <价值>

例：
作为 管理员
我想要 给角色批量分配权限
以便 节省重复操作时间
```

### 5. UI/UX

- 关键页面截图 / 线框图（链接）
- 关键交互流程
- 边界状态的视觉处理（空数据、加载、错误）

### 6. API 契约

- 涉及的接口列表（method + path + 用途）
- 响应结构（参考 `skills/backend-response-contract`）
- 错误码

例：

```typescript
POST /api/role/list
Request: { current: 1, size: 10, keyword?: string }
Response: {
  code: 0,
  success: true,
  msg: 'ok',
  data: {
    records: Role[],
    total: 100,
    current: 1,
    size: 10
  }
}
```

### 7. 数据模型

- 新增/修改的表 / 字段
- 字段类型、长度、是否必填
- 索引设计
- 关联关系

例：

```sql
ALTER TABLE role ADD COLUMN is_builtin BOOLEAN DEFAULT false;
CREATE INDEX idx_role_builtin ON role(is_builtin);
```

### 8. 边界与异常

| 场景 | 期望行为 |
|------|---------|
| 空数据 | 显示"暂无数据"占位 |
| 加载中 | skeleton / loading |
| 加载失败 | 错误提示 + 重试 |
| 网络超时 | 友好提示 |
| 权限不足 | 提示 + 隐藏入口 |
| 并发操作 | 锁定 / 提示 |

### 9. 风险

- 技术风险
- 业务风险
- 兼容性风险（旧数据迁移、旧接口废弃）
- 性能风险
- 安全风险

每条风险要写"应对方案"。

### 10. 验收标准

- [ ] 满足 1-N 条可勾选的验收点
- [ ] 覆盖边界场景
- [ ] 性能达标
- [ ] 文档齐全

## 模板

```markdown
# <需求名>

> 日期：YYYY-MM-DD
> 作者：
> 状态：草稿 / 评审中 / 已批准

## 1. 背景

## 2. 目标

## 3. 范围

### 包含
### 不包含
### 后续

## 4. 用户故事

## 5. UI/UX

## 6. API 契约

## 7. 数据模型

## 8. 边界与异常

## 9. 风险

## 10. 验收标准
```

## Checklist

- [ ] 路径 `.docs/<月-日>/` 正确
- [ ] 文件名中文
- [ ] 10 个章节齐全（按需可省略 5/6/7）
- [ ] 目标可衡量
- [ ] 范围明确（含/不含/后续）
- [ ] 边界场景表完整
- [ ] 风险有应对方案
- [ ] API 契约、截图、日志和用户反馈已脱敏，无凭据、个人信息、服务器情报
- [ ] 验收标准可勾选

## 写完下一步

用 `requirement-review` skill 自我审查。
