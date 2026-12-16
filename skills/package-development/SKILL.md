---
name: package-development
description: 项目包（@pkg/*、@behind/*）的开发规范。Invoke when 创建新包、修改 packages/* 下包、改包导出/依赖/版本. 覆盖: 包职责边界、依赖方向、版本、导出、SCSS 暴露、import 来源约束（禁止直接 import 路径、禁止直接 import ant-design-vue）。
---

# package-development（项目包开发规范）

## When to use

- 创建新包（@pkg/*、@behind/*）
- 修改 packages/* 下任何包
- 改包导出（package.json / index.ts）
- 跨包依赖调整

## When NOT to use

- 改包内组件（用 `vue-component-dev`）
- 仅改样式（用 `style-writing`）

## Source of truth

- AGENTS.md §9（公共包）
- `skills/vue-component-dev`
- `skills/component-extract`

## 包职责边界

### backend/packages

| 包 | 职责 | 禁止 |
|----|------|------|
| `@behind/common` | 路径、分页、文件 IO、环境工具 | 业务语义 |
| `@behind/utils` | 全局错误处理等工具 | 业务语义 |

**业务语义代码**（qrcode/countdown/mock）**禁止**进入通用包，**禁止**循环依赖。

### admin/packages

| 包 | 职责 |
|----|------|
| `@pkg/core` | 业务通用：useSearchTable / useTableAction / useModal |
| `@pkg/ui` | 通用 UI 组件库（无业务） |
| `@pkg/styles` | 样式系统（CSS 变量定义、SCSS 工具） |
| `@pkg/config` | 配置 |
| `@pkg/utils` | 工具函数 |
| `@pkg/jsf` | JSON Schema Form |
| `@pkg/resume` | 简历组件 |
| `@pkg/debug` | 调试工具 |
| `@pkg/file-utils` | 文件工具 |

### mini-app/packages

`@pkg/core` / `@pkg/ui` / `@pkg/styles` / `@pkg/utils` / `@pkg/config` / `@pkg/deck` / `@pkg/survey` / `@pkg/shared`

## 依赖方向（Must Follow）

```
@pkg/ui      ← @pkg/core  ← 业务 apps
@pkg/styles  ← @pkg/ui
@pkg/utils   ← 所有
@pkg/config  ← 所有
```

**禁止**反向依赖：
- ❌ `@pkg/ui` import `@pkg/core`（业务污染 UI 库）
- ❌ `@pkg/styles` import `@pkg/ui`
- ❌ `@pkg/core` import 具体 `ant-design-vue` 或路径 `@pkg/ui/src/...`

## import 来源约束（硬规则）

```typescript
// ✅ 公共包名导入
import { Button, Modal } from '@pkg/ui'
import { useSearchTable, useTableAction } from '@pkg/core'
import { reqToast, reqResolve } from '@pkg/utils'

// ❌ 禁止：直接路径导入（破坏包边界）
import Button from '@pkg/ui/src/components/button/index.tsx'
import { reqResolve } from '@pkg/utils/src/http/index.ts'

// ❌ 禁止：业务 apps 直接 import 第三方 UI 库（必须经 @pkg/ui 封装）
import { Button } from 'ant-design-vue'
import { ElButton } from 'element-plus'
```

**例外**：包内部自己的子模块之间可以路径导入（自洽）。

## 包配置文件（package.json 必填）

```json
{
  "name": "@pkg/xxx",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "main": "src/index.ts",
  "types": "src/index.ts",
  "exports": {
    ".": "./src/index.ts",
    "./styles": "./src/styles/index.scss"
  }
}
```

## SCSS 暴露

- 包内 SCSS **不**自动注入到业务
- 通过 `package.json#exports["./styles"]` 显式暴露
- 业务 SCSS 中 `@use '@pkg/styles'` 主动导入
- **禁止** 跨包 `@import '@pkg/ui/src/styles/...'`

## 版本管理

- 遵循 [SemVer](https://semver.org/lang/zh-CN/)
- `主版本号.次版本号.修订号`：
  - 主版本：不兼容的 API 修改
  - 次版本：向下兼容的功能新增
  - 修订号：向下兼容的问题修复
- **变更日志**（CHANGELOG.md）：
  - 记录每个版本的变更内容
  - 标注 Breaking Changes
  - 关联 Issue 或 PR 编号

## 公共组件要求

- [ ] TypeScript 类型定义完整
- [ ] README（含 Props/Events/Slots/示例）
- [ ] 单元测试覆盖率 ≥ 80%
- [ ] 使用 demo（Storybook 或 demo/ 目录）
- [ ] CHANGELOG 记录

## Checklist

- [ ] 包职责清晰（参考职责表）
- [ ] 无反向依赖（UI 不引 core、styles 不引 UI）
- [ ] import 走公共包名（不路径、不直引第三方）
- [ ] SCSS 通过 `exports["./styles"]` 暴露
- [ ] 公共组件有 README + 单测 + demo
- [ ] CHANGELOG 更新

## 真实范例

### ✅ 好例
- [packages/ui/src/index.ts](file:///Z:/frontAndBehind/frontApps/packages/ui/src/index.ts) — 包导出
- [packages/core/src/index.ts](file:///Z:/frontAndBehind/frontApps/packages/core/src/index.ts) — 包导出
- [packages/styles/src/variables/index.scss](file:///Z:/frontAndBehind/frontApps/packages/styles/src/variables/index.scss) — SCSS 暴露

### ❌ 反例

```typescript
// ❌ 反向依赖
// @pkg/ui/src/index.ts
import { useSearchTable } from '@pkg/core' // 错！业务污染 UI

// ❌ 路径导入
// 业务代码
import Button from '@pkg/ui/src/components/button/index.tsx'

// ❌ 直接引第三方
import { Button } from 'ant-design-vue'
```

## 常见错误

| 错误 | 修复 |
|------|------|
| `@pkg/ui` 引 `@pkg/core` | 反向依赖，禁止。提取到 `@pkg/utils` |
| 业务代码路径导入 `@pkg/ui/src/...` | 改 `from '@pkg/ui'` |
| 业务代码直引 `ant-design-vue` | 走 `@pkg/ui` 封装 |
| 跨包 `@import '@pkg/ui/src/styles/...'` | 改 `exports["./styles"]` + 业务主动 import |
| 公共 API 改动无 CHANGELOG | 补 CHANGELOG + 主版本 bump |
