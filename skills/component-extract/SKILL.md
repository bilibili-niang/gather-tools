---
name: component-extract
description: 何时与如何抽离公共组件。Invoke when 同一 UI 逻辑/同一 SCSS 在 2+ 文件出现,或 3+ 业务页面共用某段 TSX,或用户说"抽组件"/"复用"/"公共化". 决策树: 业务私有→workspace 内组件;跨工作区→@pkg/core;通用 UI→@pkg/ui。
---

# component-extract（组件抽离决策）

## When to use

- 同一 UI 逻辑 / 同一段 SCSS 在 2+ 文件出现
- 3+ 业务页面共用某段 TSX
- 用户说"抽组件"/"复用"/"公共化"/"封装一个"
- 单文件 > 1000 行

## When NOT to use

- 抽离会引入更大复杂度（业务强耦合、状态多）
- 只出现 1 次（暂不抽，等出现 2+ 次再说）

## Source of truth

- AGENTS.md §7.1（组件分级）
- `skills/vue-component-dev`（组件写法）
- `skills/package-development`（包级约束）

## 决策树

```
Q1: 这段代码是否脱离具体业务仍可用？
  │
  ├─ 否 → 业务私有组件
  │       └─ apps/<workspace>/src/views/<page>/components/<Name>/
  │
  └─ 是 → Q2: 有多少页面/项目在用？
            │
            ├─ 1 个 workspace 内 → @pkg/core（业务通用）
            │
            └─ 2+ workspace → Q3: 是否含具体业务逻辑？
                                  │
                                  ├─ 含业务 → @pkg/core
                                  │
                                  └─ 纯展示 → @pkg/ui（基础 UI）
```

## 抽离评估 4 问

| 评估项 | 通过条件 |
|--------|---------|
| **通用性** | 脱离具体业务仍可独立使用（无强耦合业务 prop） |
| **复用频率** | 2+ 项目使用（@pkg/ui） / 3+ 页面使用（@pkg/core） |
| **维护成本** | 抽离后维护成本 **<** 复制粘贴 |
| **稳定性** | API 已稳定，**未来不会频繁改动** |

**4 项都通过才抽**，否则保留原地。

## 抽离步骤

### Step 1. 决策

跑过上面 4 问，确认要抽到哪一级（@pkg/ui / @pkg/core / 私有）。

### Step 2. 创建文件结构

按 `skills/vue-component-dev` 的文件结构：

```
ComponentName/
├── index.tsx
├── index.scss
├── types.ts        # 复杂时
├── __tests__/      # 公共组件必填
└── demo/
```

### Step 3. API 设计（声明式）

- 显式 `props`（不 `[key: string]: any`）
- 显式 `emits`（`onXxx` 命名）
- 显式 `slots`（`vSlots`）
- 避免 `h()`，用 TSX

### Step 4. 替换引用

```typescript
// 替换前（散落多文件）
const MyButton = ...

// 替换后（统一导入）
import { MyButton } from '@pkg/ui' // 或 @pkg/core
```

### Step 5. 验证

- [ ] 替换处功能不变
- [ ] 公共组件单测覆盖 ≥ 80%
- [ ] 公共组件 README + demo
- [ ] `pnpm type-check` / `pnpm lint` 通过

## 反模式（不抽离的场景）

- **只出现 1 次**：等出现 2+ 次再抽
- **业务强耦合**：依赖具体业务 prop，强抽会导致 API 复杂
- **高度定制化**：每次使用差异大，复用率低
- **API 不稳定**：业务还在快速变化，抽离会变成"反复改两处"

## Checklist

- [ ] 跑过 4 问评估（通用性/复用频率/维护成本/稳定性）
- [ ] 决策了归属（@pkg/ui / @pkg/core / 私有）
- [ ] 用了 `vue-component-dev` 的文件结构
- [ ] API 用声明式（明确 props/emits/slots）
- [ ] 公共组件有 README + 单测 + demo
- [ ] 替换了所有引用处
- [ ] 自测通过（typecheck + lint）

## 真实范例

### ✅ 好例

项目内已有的抽离范例：

- **基础 UI**：`.opencode/skills/css-variable-reference` 涉及的 `ice-` 前缀组件
- **业务通用**：`@pkg/core` 下的 `useSearchTable` 组件：
  - [packages/core/src/components/search-table/table.tsx](file:///Z:/frontAndBehind/frontApps/packages/core/src/components/search-table/table.tsx)
  - [packages/core/src/components/search-table/filter.tsx](file:///Z:/frontAndBehind/frontApps/packages/core/src/components/search-table/filter.tsx)

### ❌ 反例

```tsx
// ❌ 1 处出现就抽，徒增复杂度
const useOnce = () => { /* 只在 A 页面用 */ }

// ❌ API 强耦合业务，强行抽到 @pkg/ui
interface UserPickerProps {
  userId: string      // 强业务
  currentRole: string // 强业务
  onChange: ...
}
// 应放 @pkg/core 而非 @pkg/ui
```
