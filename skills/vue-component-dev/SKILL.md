---
name: vue-component-dev
description: Vue 3 + TSX 组件开发规范。Invoke when 用户说"新建组件"/"抽组件"/"封装组件"/"写一个 X 组件". 覆盖: 组件分级、TSX 写法、props/emits/slots 命名、文件结构、CSS 变量、声明式 API。
---

# vue-component-dev（Vue/TSX 组件开发）

## When to use

- 创建新组件（业务组件、UI 组件）
- 抽离公共组件
- 改组件 API

## When NOT to use

- 仅改样式（用 `style-writing`）
- 改公共包导出的结构（用 `package-development`）

## Source of truth

- AGENTS.md §7.1-7.4（组件分类、TSX、文件结构）
- `skills/component-extract`（抽离决策）
- `skills/package-development`（包级约束）

## 组件分级

| 级别 | 位置 | 抽离阈值 |
|------|------|---------|
| 基础 UI 组件 | `admin/packages/ui/src/components/` | 2+ 项目使用 |
| 业务通用组件 | `admin/packages/core/src/components/` | 3+ 页面使用 |
| 页面组件 | `apps/xxx/src/views/xxx/components/` | 不抽离 |

详见 `skills/component-extract`。

## 文件结构

```
ComponentName/
├── index.tsx          # 组件入口（必填）
├── index.scss         # 组件样式（必填）
├── types.ts           # 类型定义（复杂时拆）
├── utils.ts           # 工具函数（按需）
├── __tests__/         # 单元测试（公共组件必填）
│   └── index.spec.ts
└── demo/              # 使用示例（公共组件必填）
    └── basic.vue
```

**单文件 > 1000 行 → 抽组件**。

## TSX 写法（Must Follow）

- ✅ **支持 TSX**
- ❌ **禁止** `h()` 函数渲染 DOM
- ❌ **`.vue` 文件 `<script setup>` 中不支持 JSX**，vue-jsx 插件仅对 `.tsx` 生效
- ✅ JSX 配置必须抽到独立 `.tsx` 文件

### 命名

| 元素 | 规范 | 示例 |
|------|------|------|
| 组件名 | **PascalCase，不加 Ui/Ice 前缀** | `Card`、`RoleList`、`UserPicker` |
| Vue `name` 属性 | 与组件名一致，**不加 Ui 前缀** | `name: 'Card'`、`name: 'RoleList'` |
| 文件夹 | kebab-case 或 PascalCase | `card/`、`role-list/` 或 `RoleList/` |
| Props | camelCase | `dataSource`、`onChange` |
| Emits | camelCase `onXxx` | `onSubmit`、`onClose` |
| CSS 类 | BEM + `ice-` 前缀 | `.ice-role-list__item--active` |
| Slot 名 | camelCase | `header`、`footer`、`item` |

> **注意**：`@pkg/ui` 底层 thin wrapper 组件是对 ant-design-vue 的再封装，其 `name` 直接用语义化的 PascalCase 即可（如 `Card`、`Table`），无需加 `Ui`/`Ice` 等前缀来区分。CSS 类名统一用 `ice-` 前缀已足够区分命名空间。

## Props 设计

### 声明式 API（优先）

```typescript
// ✅ 好的声明式
interface MyComponentProps {
  dataSource: DataItem[]
  config: {
    showHeader: boolean
    pagination: PaginationConfig
  }
  onChange: (value: DataItem) => void
  vSlots?: {
    header?: () => VNode
    footer?: () => VNode
  }
}
```

### 禁止

```typescript
// ❌ 避免命令式
h('div', { class: 'my-class' }, children)

// ❌ 避免过度灵活
interface BadProps {
  [key: string]: any
}
```

## 引用规范

```typescript
// ✅ 必须从公共包导入
import { Button, Modal } from '@pkg/ui'
import { useSearchTable, useTableAction } from '@pkg/core'

// ❌ 禁止直接路径
import Button from '@pkg/ui/src/components/button/index.tsx'
```

## 可检索注释（Must Follow）

文件头必须记录页面/组件中文名、路由或菜单入口、职责、上游组件与数据源：

```tsx
/**
 * 账号管理页面
 * 路由：/permission/account
 * 职责：账号列表、新增、编辑、启用/停用、删除
 * 上游组件：@pkg/core AccountPage
 * 数据源：/api/user/list
 */
```

长文件按区块补分区注释，便于从页面元素反查代码：

```tsx
// ---- 常量与枚举 ----
// ---- 页面状态 ----
// ---- 工具函数 ----
// ---- 筛选条件 ----
// ---- 表格列定义 ----
// ---- 操作按钮 ----
// ---- 渲染区块 ----
```

关键 JSX 区块同时保留可见标签与 i18n key：

```tsx
{/* 新增账号按钮｜i18n: perm.account.add */}
```

- 组件名必须语义化，禁止 `componentName`、空 `emits: ['']` 这类占位写法。
- 注释是检索锚点和意图说明，不逐行翻译代码；不写凭据、个人信息或服务器情报。

## 样式规范

- 用 `class + scss`，**禁止** `style={{...}}` 内联样式
- 颜色/阴影/圆角/间距 全部 CSS 变量，**禁止**硬编码
- 前缀 `ice-`
- 详见 `skills/style-writing`、`skills/css-variable-reference`

## 公共组件必填项

- [ ] TypeScript 类型定义完整
- [ ] README（含 Props/Events/Slots/示例）
- [ ] 单元测试覆盖率 ≥ 80%
- [ ] 使用 demo（Storybook 或 demo/ 目录）
- [ ] 更新 CHANGELOG（改动公共 API 时）

## Checklist

- [ ] 选对组件级别（@pkg/ui / @pkg/core / 页面私有）
- [ ] 单文件 < 1000 行
- [ ] 文件结构正确（index.tsx + index.scss + ...）
- [ ] 用 TSX（不用 h()）
- [ ] 命名规范（PascalCase / camelCase / BEM）
- [ ] props 用声明式 API（避免 [key: string]: any）
- [ ] 从公共包导入（不引路径）
- [ ] 样式用 CSS 变量（不硬编码）
- [ ] 文件头包含中文名、路由/入口、职责、上游组件或数据源
- [ ] 长文件有关键分区注释，关键区块标注可见标签与 i18n key
- [ ] 组件名语义化，无占位组件名或空 emits
- [ ] 公共组件有 README + 单测

## 真实范例

### ✅ 好例

参考真实组件：

- [packages/ui/src/components/menu/index.tsx](../../frontApps/packages/ui/src/components/menu/index.tsx) — 基础 UI 组件
- [packages/core/src/components/search-table/table.tsx](../../frontApps/packages/core/src/components/search-table/table.tsx) — 业务通用组件
- [packages/core/src/components/search-table/filter.tsx](../../frontApps/packages/core/src/components/search-table/filter.tsx) — 业务通用组件

### ❌ 反例

```tsx
// ❌ 错误：路径导入
import Button from '@pkg/ui/src/components/button/index.tsx'

// ❌ 错误：内联样式
<div style={{ color: '#1677ff' }}>

// ❌ 错误：h() 渲染
h('div', { class: 'foo' }, children)

// ❌ 错误：emoji
<Button>🗑️ 删除</Button>
```

## 常见错误

| 错误 | 修复 |
|------|------|
| 路径 `@pkg/ui/src/...` | 改 `from '@pkg/ui'` |
| 内联 `style={{ color: '#xxx' }}` | 用 `class` + scss CSS 变量 |
| `h('div', ...)` | 改 TSX |
| 业务组件放进 `@pkg/ui` | 重检分类，应放 `@pkg/core` |
| 单文件 > 1000 行 | 抽组件 |
| 公共组件无 README / 无单测 | 补齐 |
