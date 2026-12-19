---
name: commit-message
description: 生成 conventional commit 提交信息。Invoke when 用户说"提交"/"commit"/"生成 commit 信息"/"提交信息". 输出 message 草稿,**不自动执行 git commit**。粒度建议按主题拆分,不堆叠多个不相关改动,且不携带凭据或个人信息。
---

# commit-message（提交信息生成）

## When to use

- 用户说"提交"/"commit"/"生成提交信息"
- 准备 git commit

## When NOT to use

- 写代码中（用 `implementation-guide`）
- 改完 PR 想自动合（用 IDE 流程）

## Source of truth

- AGENTS.md §12（Skills 体系）
- `skills/code-review-checklist`（自检后）

## Conventional Commits 格式

```
<type>(<scope>): <description>

<body>

<footer>
```

### type 必选

| type | 用途 |
|------|------|
| `feat` | 新功能 |
| `fix` | bug 修复 |
| `refactor` | 重构（既非 feat 也非 fix） |
| `perf` | 性能优化 |
| `style` | 样式调整（不影响逻辑） |
| `docs` | 文档 |
| `test` | 测试 |
| `chore` | 构建/CI/工具/依赖 |
| `revert` | 回滚 |

### scope 可选

模块名，如 `menu`、`table`、`use-search-table`、`AGENTS.md`、`skill/css-variable-reference`。

### description

- 中文，**祈使句**，**不超过 72 字符**
- 首字母不大写，结尾无句号
- 例：`修复 useSearchTable 表头偏移问题`

### body

- 解释 **为什么** 改，不是 **改了什么**
- 多行，每行 ≤ 100 字符
- 用 `-` 列点

### footer

- 关联 Issue：`Closes #123` / `Refs #456`
- 重大变更：`BREAKING CHANGE: <说明>`

## 粒度建议（Must Follow）

- **按主题拆 commit**，不堆叠不相关改动
- 一个 commit 只做一件事
- 例：
  - `fix(table): 修复 thead 偏移`
  - `refactor(view): 统一列表页 Table 写法`
  - `chore(AGENTS): 重构 skill 体系`

## 流程

1. **先 `git diff`** 看具体改动
2. **分析改动归属**（如 UI / 业务 / 配置 / 文档）
3. **建议拆 commit**（如改动跨主题）
4. **逐个生成 message**
5. **输出预览**，**不自动 git commit**

## Checklist

- [ ] type 正确（feat/fix/refactor/...）
- [ ] scope 准确（具体到模块）
- [ ] description ≤ 72 字符、祈使句
- [ ] body 解释"为什么"（不解释"改了什么"）
- [ ] 提交信息无凭据、账号、token、服务器地址、私人路径或个人信息
- [ ] 按主题拆 commit（不堆叠）

## 真实范例

### ✅ 好例

```
fix(table): 修复 useSearchTable 表头偏移

在 st-body 没有滚动条时，antd Table 的 sticky 配置仍会给
<thead> 加上 position: sticky; top: Xpx 样式，导致表头被永久
偏移。

修复：
- 在 table.tsx 的 resize() 中检测滚动条
- 无滚动条时禁用 sticky，省略 scroll.y
```

### ❌ 反例

```
修改了一些东西
- 改了 A 文件
- 改了 B 文件
- 顺手改了 C 文件
```

## 输出格式

```markdown
## 建议的 Commit 拆分

### Commit 1: <type>(<scope>): <description>
<body>

### Commit 2: <type>(<scope>): <description>
<body>

---

## 预览命令

\`\`\`bash
git add <files>
git commit -m "<message>"
\`\`\`

> **不自动执行**，等用户确认。
```

## 强制要求

**不**自动执行 `git commit`。**不**自动 push。**不**自动 amend。
只生成 message 草稿 + 文件列表，等用户手动执行。

提交信息同样是公开仓库材料，禁止写入：密码、secret、token、API Key、服务器 IP、内部域名、SSH 地址、私人机器路径、账号口令、联系方式。需要说明环境时只写“开发环境”“生产环境”“本地回环示例”。
