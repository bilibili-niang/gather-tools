---
name: code-review-checklist
description: 提交代码前的自检清单。Invoke before git commit or MR or when 用户说"审查代码"/"review"/"自查". 覆盖: 硬编码颜色、跨包 SCSS、组件分级、useSearchTable 写法、reqToast 规范、命名、公开仓库脱敏、AGENTS.md 强约束项。
---

# code-review-checklist（代码审查清单）

## When to use

- 提交代码前自检
- 用户说"审查代码"/"review"/"code-review"
- 准备 MR / PR

## When NOT to use

- 写需求文档阶段（用 `requirement-review`）
- 还没改完代码中途

## Source of truth

- AGENTS.md §7-§11（前后端核心规则）
- AGENTS.md §15（跨链路共享概念单一真源 / 禁止兜底逻辑）
- `skills/INDEX.md`

## 强制审查项（Must Check）

### A. CSS / 样式（高优）

- [ ] **无硬编码颜色**：grep 颜色字面量 `#[0-9a-fA-F]{3,6}` / `rgb` / `rgba`，全部应改为 `var(--xxx)`
- [ ] **无硬编码阴影/圆角/间距**：grep `box-shadow` / `border-radius` / `padding` / `margin` 的具体 px 值
- [ ] **优先使用 `--ice-color-*`**：项目主变量
- [ ] **无 `--tw-*`**：Tailwind 内部变量
- [ ] **无自创变量名**（如 `--my-color`）

### B. 组件 / 导入

- [ ] **从公共包导入**：`import { X } from '@pkg/ui'` / `@pkg/core`，**禁止** `@pkg/ui/src/...` 路径
- [ ] **无 `h()` 函数**渲染 DOM
- [ ] **无 emoji 图标**
- [ ] **使用 `useTableAction`**，按钮 `icon + 文字` 或仅 `icon`
- [ ] 标准新增/编辑/删除使用 `useCrud`，新增按钮位于 `useSearchTable.toolbar`
- [ ] 表单字段和必填规则定义在 `useCrud.schema`，无手写 `Modal + Form + ref`
- [ ] 页面/组件文件头记录中文名、路由或入口、职责、上游组件或数据源
- [ ] 长文件有常量、状态、工具函数、表格列、操作按钮、渲染区块等分区注释
- [ ] 关键 JSX 区块标注可见标签与 i18n key；组件名语义化，无占位组件名
- [ ] 单文件 < 1000 行（> 1000 强制抽组件）

### C. SearchTable 列表

- [ ] **使用 `requestURL`**，**禁止** `customRequest` 包装 `api.getList()`
- [ ] 响应结构 `{ success, data: { records, total, current, size } }`
- [ ] 包装组件返回 `<Table/>`，**禁止** `return () => { return Table }`（VNode 工厂）

### D. API 请求

- [ ] **使用 `reqToast` + `reqResolve`**
- [ ] **禁止** `successMsg: ''`（空字符串会显示响应 msg）
- [ ] 列表接口返回完整 `{ records, total, current, size }`

### E. 后端

- [ ] 严格分层 `Router → Controller → Service → Repository`
- [ ] **Router/Controller 无 SQL**
- [ ] `services/databaseService.ts` 无业务逻辑
- [ ] 响应统一 `{ code, success, msg, data }`

### F. 命名 / 风格

- [ ] 组件名 PascalCase，props camelCase，事件 camelCase
- [ ] BEM 风格：`.ice-component__element--modifier`
- [ ] SCSS 中 SCSS 变量 `$xxx` 仅在 `additionalData` 注入的包内有效，**跨包用 CSS 变量**

### G. 测试 / 文档

- [ ] 公共组件有 README + JSDoc
- [ ] 公共组件单测覆盖率 ≥ 80%
- [ ] 改动公共 API → 更新 CHANGELOG
- [ ] 文档改动放 `.docs/<月-日>/`
- [ ] 文档、注释、截图、示例配置无真实账号、口令、token、内部地址或个人信息

### H. 跨链路共享概念单一真源（AGENTS.md §15）

- [ ] **无第二实现**：动「归一/清洗/判定/格式化」类逻辑前已全仓 Grep，确认没有重复造轮子
- [ ] **调用方 import 真源**：需扩展就在真源文件加导出，没有内联重写
- [ ] **新真源已登记**：若引入新概念真源，已回写 AGENTS.md §15 的「现有登记」清单

### I. 提交规范

- [ ] 改动分主题 commit（不堆叠）
- [ ] commit message 用 conventional 格式
- [ ] commit message 不携带凭据、账号、服务器地址或私人路径
- [ ] 不提交本地数据库、`.env`、`node_modules`

## 自检命令

```bash
# 硬编码颜色
rg -n '#[0-9a-fA-F]{3,6}\b' admin/apps admin/packages

# 硬编码 rgba
rg -n 'rgba?\(' admin/apps admin/packages

# 禁止的 import 路径
rg -n "from '@pkg/[^']+src/" admin/apps admin/packages

# emoji
rg -n '[\x{1F300}-\x{1F9FF}]' admin/apps admin/packages

# h() 函数
rg -n "import \{ h \}|h\(['\"]" admin/apps admin/packages

# successMsg: ''
rg -n "successMsg:\s*''" admin/apps admin/packages
```

## 真实范例

### ✅ 好例
- [packages/ui/src/components/menu/index.tsx](../../frontApps/packages/ui/src/components/menu/index.tsx)：用 CSS 变量选中态
- [packages/core/src/components/search-table/table.tsx](../../frontApps/packages/core/src/components/search-table/table.tsx)：useSearchTable 包装

### ❌ 反例
- `apps/admin/src/views/xxx/BadExample.tsx`（不存在，反面教材靠规则约束）

## 输出格式

审查完成后，按以下格式输出：

```markdown
## Code Review 报告

### 严重（必须修复）
- 文件:行号 — 问题 — 建议

### 建议（可优化）
- ...

### 通过
- A. CSS/样式：✅
- B. 组件/导入：✅
- ...
```

**只列问题**——通过的项不重复写。
