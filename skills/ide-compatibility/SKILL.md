---
name: ide-compatibility
description: Trae / Claude Code 工具能力对照与目录发现配置。Invoke when 用户报"工具不支持"/"MCP 连不上"/"skill 不触发" or AI 自身遇到工具能力差异. 提供 fallback 方案、目录配置示例、frontmatter 字段兼容性。
---

# ide-compatibility（AI 工具兼容）

## When to use

- 用户报"工具不支持"/"skill 不触发"
- MCP 工具连不上
- AI 自身遇到工具能力差异
- 配置新 AI 工具到本项目

## When NOT to use

- AI 工具正常运行（用其他 skill）
- AI 模型选择问题（不在本 skill 范围）

## Source of truth

- AGENTS.md §14（其他注意事项）
- `skills/INDEX.md`（skill 总目录）

## 工具能力对照

| 能力 | Trae | Claude Code CLI | OpenCode | GitHub Copilot |
|------|------|----------------|----------|---------------|
| **Skills 协议** | ✅ 兼容 Agent Skills | ✅ 完整支持 | ✅ | ✅ |
| **项目默认扫描** | `.opencode/skills/`、`.trae/skills/` | `.claude/skills/` | `.opencode/`、`.agents/` | `.github/skills/` |
| **MCP 工具** | ✅ | ✅ | ✅ | ✅ |
| **多文件任务** | ✅ SubAgent | ✅ SubAgent | ✅ | ✅ |
| **MCP 浏览器** | ✅ Playwright | ✅ 通过 MCP | ✅ | ✅ |
| **description 字符限制** | ≤ 200 (实际) | 1-1024 (官方) | 1-1024 | 1-1024 |
| **frontmatter 字段** | name + description | name + description + license + compatibility + metadata | 同 Claude | 同 Claude |

## 本项目 skills 目录

**项目 skills 在 `skills/`（无前导点）**。

### Trae 不扫描 `skills/`，需配置

创建 `.trae/settings.json`（项目级）：

```json
{
  "skill_directories": ["skills"]
}
```

> ⚠️ 实际配置项名以 Trae 官方文档为准。Trae 对 `skill_directories` 字段的解析行为可能与预期不同，**实测验证**。

### Claude Code 不扫描 `skills/`，需配置

创建 `.claude/settings.json`（项目级）：

```json
{
  "additionalDirectories": ["skills"]
}
```

`additionalDirectories` 会扫描子目录中的 `SKILL.md`。

### OpenCode 自动发现

无需配置。OpenCode 同时扫描 `.opencode/skills/` 与 `.agents/skills/`。

**本项目用 `skills/`**：在 OpenCode 中**需**配置或建 symlink：

```bash
# 项目根执行
mkdir -p .opencode
# Linux/macOS
ln -s ../skills .opencode/skills
# Windows（需开发者模式）
New-Item -ItemType SymbolicLink -Path .opencode/skills -Target ../skills
```

### GitHub Copilot 不支持本项目 `skills/`

Copilot 只扫描 `.github/skills/`，如需在 Copilot 中使用本项目 skills：

```bash
ln -s ../skills .github/skills  # Linux/macOS
```

或复制 skills 内容到 `.github/skills/`（不推荐——双份维护）。

## frontmatter 兼容性

### 推荐写法（所有工具通用）

```yaml
---
name: my-skill
description: 中文描述，含 WHAT + WHEN，≤ 200 字符
---
```

### 避免使用（Trae 解析行为未知）

```yaml
---
name: my-skill
description: ...
allowed-tools: Read, Grep        # ❌ Trae 可能忽略或报错
disallowedTools: []               # ❌ 同上
effort: medium                    # ❌ 同上
maxTurns: 5                       # ❌ 同上
model: claude-sonnet              # ❌ 同上
---
```

**保守原则**：本项目所有 SKILL.md **仅使用** `name` + `description` 两个 frontmatter 字段。

## MCP 工具能力

| MCP 服务 | 用途 | 注意事项 |
|---------|------|---------|
| playwright | 浏览器自动化、截图、登录态保持 | 需保持登录态，cookie 注入有效 |
| github | GitHub API（Issue / PR / 文件） | 需配置 token |
| postgres | 数据库直连 | 不推荐生产库 |
| file-system | 文件操作 | 已有 Read/Write/Edit 工具，**无需** |

## Fallback 方案

如果 skill 自动触发不工作：

1. **手动读 INDEX.md**：找到对应 skill 路径
2. **用 Read 工具加载** SKILL.md
3. **按其中规则执行**

```text
AI: 我先读 skills/INDEX.md 找到当前任务对应的 skill...
[Read skills/INDEX.md]
[Read skills/<skill-name>/SKILL.md]
[按 SKILL.md 规则执行]
```

## 常见问题

| 问题 | 解决 |
|------|------|
| Trae 找不到 `skills/` | 配 `.trae/settings.json` 或 symlink 到 `.trae/skills/` |
| Claude 找不到 `skills/` | 配 `.claude/settings.json` 的 `additionalDirectories` |
| SKILL.md description 不触发 | 改写 description 含明确关键词 |
| MCP playwright 连不上 | 检查 MCP 服务配置 + 重启工具 |
| Cookie 失效跳 login | 用浏览器 MCP 重新登录或注入 mock token |
| 工具自动改文件不放心 | 配 permission 模式：每次改文件需确认 |

## 配置脚本

`scripts/setup-ide.sh`（参考）：

```bash
#!/bin/bash
# 为 Trae 创建 symlink
mkdir -p .trae
ln -sf ../skills .trae/skills 2>/dev/null

# 为 Claude Code 创建配置
mkdir -p .claude
cat > .claude/settings.json <<EOF
{
  "additionalDirectories": ["skills"]
}
EOF

echo "✅ IDE 配置完成"
```

Windows PowerShell 版：

```powershell
# Trae
New-Item -ItemType SymbolicLink -Path .trae/skills -Target ../skills -Force

# Claude Code
@{
  additionalDirectories = @("skills")
} | ConvertTo-Json | Set-Content .claude/settings.json

Write-Host "✅ IDE 配置完成"
```

## Checklist

- [ ] 配置文件已创建（`.trae/settings.json` / `.claude/settings.json`）
- [ ] 或 symlink 已建立（`.trae/skills` / `.claude/skills`）
- [ ] frontmatter 仅 `name` + `description`
- [ ] description ≤ 200 字符、含 WHAT + WHEN
- [ ] AI 实际能自动加载 skill（实测）
