---
name: docs-convention
description: 项目所有文档类型（需求/设计/改动记录/bug 调查/实施记录）的存放规范与写法。Invoke when 写/审/查项目任何 .docs/ 下的文档,或用户说"写文档"/"改文档"/"补文档". 集中说明路径约定、命名、必填内容,具体类型加载对应 skill (requirement-writing/bug-investigation)。
---

# docs-convention（项目文档规范）

## When to use

- 写**任何项目文档**到 `.docs/` 目录
- 审/查/补项目文档
- 不确定文档应该放哪、用什么模板
- 用户说"写文档"/"改文档"/"补文档"

## When NOT to use

- 写代码（用 `implementation-guide`）
- 写需求文档**章节**的细节（用 `requirement-writing`）
- 调查 bug 过程记录（用 `bug-investigation`）

## Source of truth

- AGENTS.md §11（文档存放基础约定）
- `skills/requirement-writing`（需求文档章节模板）
- `skills/requirement-review`（需求审查清单）
- `skills/bug-investigation`（bug 调查过程记录）

## 文档存放规则

### 路径

```
.docs/
├── <月>-<日>/                       # 按日期分目录
│   ├── <文件名>.md                 # 文档
│   ├── <文件名>.md
│   └── ...
└── ...
```

**禁止**在 `.docs/` 根目录直接放文档，**必须**放日期子目录。

### 命名

| 规则 | 示例 |
|------|------|
| 日期格式 `MM-DD` | `06-15` |
| 文件名**中文** | `角色管理功能需求.md` |
| **禁止**用空格 / 下划线 | ❌ `角色管理_需求.md` ✅ `角色管理需求.md` |
| 同日多文档用语义区分 | `角色管理功能需求.md`、`角色管理功能设计.md`、`角色管理改动记录.md` |
| 同一需求多版本加 `-v2` 后缀 | `角色管理功能需求-v2.md` |

### 月度目录合并

- 同一月份的所有日期子目录可保留，**不强制合并**
- 超过 3 个月的旧目录可移到 `.docs/archive/<年>-<月>/`

## 文档类型与对应模板

| 文档类型 | 触发场景 | 模板文件 | 对应 skill |
|---------|---------|---------|-----------|
| **需求文档** | 新功能/新页面/大改 | [templates/requirement.md](file:///Z:/frontAndBehind/skills/docs-convention/templates/requirement.md) | `requirement-writing` |
| **设计文档** | 涉及架构/技术选型/复杂逻辑 | [templates/design.md](file:///Z:/frontAndBehind/skills/docs-convention/templates/design.md) | `docs-convention`（本 skill） |
| **改动记录** | 改完代码后，留痕 | [templates/change-log.md](file:///Z:/frontAndBehind/skills/docs-convention/templates/change-log.md) | `docs-convention`（本 skill） |
| **bug 调查** | 复杂 bug 调查过程 | [templates/bug-investigation.md](file:///Z:/frontAndBehind/skills/docs-convention/templates/bug-investigation.md) | `bug-investigation` |
| **实施记录** | 阶段性实施（重构/迁移/上线） | [templates/implementation.md](file:///Z:/frontAndBehind/skills/docs-convention/templates/implementation.md) | `docs-convention`（本 skill） |
| **方案/调研** | 调研某项技术/库 | [templates/research.md](file:///Z:/frontAndBehind/skills/docs-convention/templates/research.md) | `docs-convention`（本 skill） |

## 必填内容（所有文档通用）

无论哪种类型，每篇文档必含：

- [ ] **标题**（`# <文档名>`）
- [ ] **日期**（顶部 metadata：日期 / 作者 / 状态）
- [ ] **背景/目的**（为什么写）
- [ ] **结论/方案**（先说结论）
- [ ] **关键内容**（按类型填章节）
- [ ] **风险/影响面**（如有）
- [ ] **后续行动**（下一步 todo 或链接）

## 文档生命周期

| 状态 | 含义 | 标记 |
|------|------|------|
| 草稿 | 初始编写中 | `状态：草稿` |
| 评审中 | 已发评审，待反馈 | `状态：评审中` |
| 已批准 | 评审通过，可执行 | `状态：已批准` |
| 已实施 | 已落地，归档 | `状态：已实施` |
| 已废弃 | 方案作废，保留作历史 | `状态：已废弃` |

**状态字段**在文档头部 metadata 中明确写。

## 文档互引规范

- 用相对路径 + `#锚点` 引用同目录其他文档
- 例：`详见 [角色管理功能设计.md](角色管理功能设计.md#架构图)`
- 跨日期目录：`详见 [../06-10/旧方案.md](../06-10/旧方案.md)`
- 引用代码：使用 `file:///...` 绝对路径

## AI 工作流

### 写新文档

1. 读本 skill（docs-convention）确认文档类型
2. 读对应类型的 skill（requirement-writing 等）
3. 用对应 `templates/*.md` 模板
4. 按章节填充
5. 写完走对应的 review skill
6. **重建索引**：运行 `node scripts/gen-docs-index.mjs`（仓库根）。`.docs/README.md` 由脚本自动生成，禁止手工登记——AI 不会记得手工登记，2026-11-20~12-15 漏登 107 篇。改名/删除文档同样要跑。`--check` 可校验索引是否过时（退出码 1 = 需重建）。

### 写改动记录（最常见）

1. 用 [templates/change-log.md](file:///Z:/frontAndBehind/skills/docs-convention/templates/change-log.md)
2. 必填：背景、改动文件、关键代码位置、改动作用、风险、验证方式
3. **不需要**走 review

### 文档审查

1. 需求文档 → `requirement-review`
2. 设计文档 → 用本 skill §"设计文档审查清单"
3. 改动记录 → 用本 skill §"改动记录审查清单"
4. bug 调查 → 走 `bug-investigation` Step 6 验证

## 设计文档审查清单

- [ ] 背景与目标清晰
- [ ] 至少 2 个备选方案 + 选型理由
- [ ] 架构图（mermaid / ascii / 链接图片）
- [ ] 数据模型（如涉及）
- [ ] API 契约（如涉及）
- [ ] 关键流程时序图
- [ ] 性能/安全/兼容性考虑
- [ ] 风险与回滚方案
- [ ] 实施计划（按阶段拆解）

## 改动记录审查清单

- [ ] 改了哪些文件（路径列表）
- [ ] 关键代码位置（行号 + 链接）
- [ ] 改动的目的（为什么改）
- [ ] 风险（如有）与验证方式（如何确认改对了）
- [ ] 关联：需求文档 / 任务 / Issue 链接
- [ ] 已运行的自测命令

## 命名反例

```text
# ❌ 错误
.docs/角色管理.md                   # 没日期子目录
.docs/06-15/role-management.md      # 英文文件名
.docs/06-15/需求.md                  # 文件名太泛
.docs/06-15/角色管理_需求.md         # 下划线
.docs/06-15/角色管理需求(草稿).md    # 括号

# ✅ 正确
.docs/06-15/角色管理功能需求.md       # 明确 + 中文 + 必填章节
.docs/06-15/角色管理功能设计.md
.docs/06-15/角色管理改动记录.md
```

## Checklist

- [ ] 路径 `.docs/<月-日>/` 正确
- [ ] 文件名中文，无空格/下划线
- [ ] 用了对应类型的模板
- [ ] 必填内容齐全（标题/日期/背景/结论/风险/后续）
- [ ] 状态字段在头部 metadata
- [ ] 文档间互引用了相对路径
- [ ] 写完走对应 review（如适用）

## 真实范例

项目根 `.docs/06-15/` 下已存在的文档：

- [ai-rules-skills-重构方案.md](file:///Z:/frontAndBehind/.docs/06-15/ai-rules-skills-重构方案.md)
  - **符合**规范：日期子目录、中文名、背景/方案/风险齐全
  - **缺失**：状态字段（建议加"已批准"）
