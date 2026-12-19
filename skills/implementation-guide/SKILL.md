---
name: implementation-guide
description: 编码前的强制 7 步开发流程。Invoke when 用户说"开发"/"实现"/"做这个需求"/"加个功能". 强制: 读需求 → 搜现状 → 加载 skill → 列影响 → 编码 → 自测 → 提交,避免上来就写代码。
---

# implementation-guide（开发指引）

## When to use

- 用户说"开发"/"实现"/"做这个需求"/"加个功能"/"做 X"
- 已经写好需求文档，要开始编码

## When NOT to use

- 纯 bug 修复（用 `bug-investigation`）
- 纯重构（用 `implementation-guide` 但重点在 step 1-2）
- 写需求文档阶段（用 `requirement-writing`）

## Source of truth

- AGENTS.md §3（AI 工作流）、§7-§11（前后端核心规则）
- `skills/INDEX.md`（找相关 skill）

## 强制 7 步流程（Must Follow）

### Step 1. 读需求

- 找 `.docs/<月-日>/xxx需求.md`，**不存在则用 `requirement-writing` 先写**
- 读懂：目标、范围、用户故事、API 契约、UI/UX、边界、风险

### Step 2. 搜现状

- 用 `Grep` / `Glob` 搜类似功能：
  - 列表查询 → `useSearchTable` 现成示例
  - 弹窗 → `useModal` + `useSearchTable` 范式
  - 后端 → 对应业务域的 Controller/Service
- **禁止**凭印象写，**必须**先看 1-2 个真实范例

### Step 3. 加载相关 skill

按任务类型加载：

| 任务 | 加载 skill |
|------|----------|
| 新建/抽组件 | `vue-component-dev`、`component-extract` |
| 写样式 | `style-writing`、`css-variable-reference` |
| 列表+弹窗 | `use-search-table-modal` |
| 后端接口 | `backend-response-contract`、`package-development` |
| 改公共包 | `package-development` |

### Step 4. 列影响面

- 会改哪些文件？**显式列出**给用户看
- 跨包改动？→ 问用户确认
- 数据库 schema 改动？→ 先迁移方案
- 涉及公共组件？→ 先 `component-extract` 决策

### Step 5. 编码

- 严格按加载的 skill 规则写
- 单文件 > 1000 行 → 抽组件
- 引用必须从公共包导入（**禁止** `@pkg/ui/src/...` 路径）

### Step 6. 自测

按目录执行：

| 改动位置 | 自测命令 |
|---------|---------|
| `frontApps/apps/admin` | `pnpm adminFront:typecheck` + `pnpm adminFront:lint` |
| `frontApps/packages/ui` 或 `core` | `pnpm adminFront:typecheck` + 引用方 build |
| `backend/apps/crossPlatformBackend` | `pnpm adminBackend:typecheck`；测试走 `tsx --test <路径>` |
| 文档 / skill / AGENTS.md | 肉眼检查 + 至少 1 次工具扫描；确认无凭据、个人信息、服务器情报、敏感日志或截图 |

### Step 7. 提交

- 用 `code-review-checklist` 自检
- 用 `commit-message` 生成提交信息
- **不自动执行 git commit**，等用户确认

## Checklist

- [ ] 读了需求文档（不存在就先写）
- [ ] 搜了类似功能，看过真实范例
- [ ] 加载了至少 1 个相关 skill
- [ ] 列出了影响面（含跨包/数据库）
- [ ] 严格按 skill 规则编码
- [ ] 跑了对应目录的自测命令
- [ ] 页面/组件文件头、分区注释和关键 JSX 检索锚点齐全
- [ ] 文档、注释、截图和提交信息已脱敏，无凭据或个人信息
- [ ] 用 `code-review-checklist` 过了一遍
- [ ] 用 `commit-message` 生成了 commit 信息

## 常见错误

| 错误 | 修复 |
|------|------|
| 没读需求直接编码 | 强制先读，否则返工 |
| 没搜现状，自创结构 | 必看 1-2 个相似页面/接口 |
| 跳过自测就提 | `pnpm typecheck` 必须过 |
| 凭印象硬编码颜色/写 inline style | 用 `style-writing` + `css-variable-reference` |
| 直接 `@pkg/ui/src/...` 路径导入 | 从 `@pkg/ui` 公共包导入 |
| 用 `h()` 函数渲染 DOM | 用 TSX |
| 改公共组件没先问 | 公共组件改动必须先 `component-extract` 决策 + 问用户 |
| emoji 图标 | 禁止，用 `@pkg/ui` 的 icon |
