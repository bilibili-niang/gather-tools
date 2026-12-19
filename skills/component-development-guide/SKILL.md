---
name: "component-development-guide"
description: "提供组件开发全流程规范指导，包括组件分类抽离标准、声明式写法规范、开发流程、测试要求和质量检查清单。Invoke when user asks about component development standards, creating new components, or component architecture decisions."
---

# 组件开发规范指南

本 Skill 提供系统化的组件开发规范，确保团队组件开发的一致性和可维护性。

## 1. 组件分类与公共库抽离标准

### 1.1 组件分级机制

| 级别 | 定义 | 存放位置 | 抽离阈值 |
|------|------|---------|---------|
| **基础 UI 组件** | 纯展示型、无业务逻辑、跨项目通用 | `admin/packages/ui/src/components/` | 2+ 项目使用 |
| **业务通用组件** | 包含通用业务逻辑、可跨页面复用 | `admin/packages/core/src/components/` | 3+ 页面使用 |
| **页面组件** | 特定页面专用、强耦合业务逻辑 | `apps/xxx/src/views/xxx/components/` | 不抽离 |

### 1.2 抽离评估标准

在决定是否将组件抽离到公共库前，评估以下维度：

- **通用性评估**：组件是否脱离具体业务仍可独立使用
- **复用频率**：是否在多个项目/页面中出现 3 次以上
- **维护成本**：抽离后维护成本是否低于复制粘贴
- **稳定性**：组件 API 是否已稳定，变更频率低

### 1.3 公共库组件要求

抽离到公共库的组件必须满足：

- [ ] 完整的 TypeScript 类型定义
- [ ] 使用文档（README 或 JSDoc）
- [ ] 单元测试（覆盖率不低于 80%）
- [ ] 使用示例（Storybook 或 Demo 页面）

## 2. 声明式写法应用规范

### 2.1 适用场景

优先采用声明式 API 设计的情况：

- 组件需要频繁组合使用（如 Form + Input + Select）
- 配置项复杂（超过 5 个独立配置参数）
- 需要提供丰富的插槽（slots）供自定义
- 组件状态管理复杂，需要外部控制

### 2.2 声明式组件设计原则

```typescript
// ✅ 好的声明式 API 设计
interface MyComponentProps {
  // 明确的数据源
  dataSource: DataItem[]
  // 明确的配置项
  config: {
    showHeader: boolean
    pagination: PaginationConfig
  }
  // 明确的回调
  onChange: (value: DataItem) => void
  // 明确的插槽
  vSlots?: {
    header?: () => VNode
    footer?: () => VNode
  }
}
```

### 2.3 禁止的写法

```typescript
// ❌ 避免命令式/混杂式写法
// 避免使用 h 函数直接渲染
h('div', { class: 'my-class' }, children)

// ❌ 避免过度灵活的 props
interface BadProps {
  [key: string]: any  // 过于宽泛
}
```

## 3. 组件开发全流程规范

### 3.1 设计阶段

**需求分析**：
- 明确组件职责边界，遵循单一职责原则
- 一个组件只负责一个功能点

**API 设计评审**：
- 命名规范：使用语义化命名（如 `onSubmit` 而非 `handleClick`）
- Props 设计：区分受控与非受控属性
- 事件设计：使用 `onXxx` 命名，参数传递完整上下文

**视觉稿确认**：
- 与设计师确认交互细节和边界情况

### 3.2 开发阶段

**文件结构**：

```
ComponentName/
├── index.tsx          # 组件入口
├── index.scss         # 组件样式
├── types.ts           # 类型定义（复杂时拆分）
├── utils.ts           # 组件工具函数
├── __tests__/         # 单元测试
│   └── index.spec.ts
```

**编码规范**：

- 组件名使用 PascalCase 且语义化，禁止 `componentName` 等占位名
- Props 使用 camelCase
- 事件名使用 camelCase（模板中自动转为 kebab-case）
- 样式类名使用 BEM 规范（`.ice-component__element--modifier`）
- 样式不能写为行内样式
- 文件头记录中文名、路由/菜单入口、职责、上游组件或数据源；长文件补常量、状态、工具函数、表格列、操作按钮、渲染区块等分区注释
- 关键 JSX 区块标注可见标签与 i18n key，方便从页面元素全局反查

### 3.3 测试要求

**单元测试覆盖率**：不低于 80%

**必测场景**：

- [ ] 基础渲染测试
- [ ] Props 变化响应测试
- [ ] 事件触发测试
- [ ] 边界情况测试（空数据、超长内容等）
- [ ] 交互行为测试（点击、聚焦、失焦等）

### 3.4 文档要求

**README.md 必须包含**：

1. 组件功能描述
2. 安装/引入方式
3. API 文档（Props、Events、Slots、Methods）
4. 使用示例（至少 3 个典型场景）
5. 版本变更日志

### 3.5 版本管理

遵循 [SemVer](https://semver.org/lang/zh-CN/) 规范：

- **主版本号**：不兼容的 API 修改
- **次版本号**：向下兼容的功能新增
- **修订号**：向下兼容的问题修复

**变更日志（CHANGELOG.md）**：

- 记录每个版本的变更内容
- 标注 Breaking Changes
- 关联 Issue 或 PR 编号

## 4. 组件库使用规范

### 4.1 样式前缀

- 组件库使用 ICE UI（`@pkg/ui`）
- CSS 类名前缀为 `ice-`（如 `.ice-btn`、`.ice-modal`）
- **禁止**使用 `ant-` 前缀（Ant Design 风格）

### 4.2 组件引用

```typescript
// ✅ 正确：从公共包导入
import { Button, Modal } from '@pkg/ui'
import { useSearchTable } from '@pkg/core'

// ❌ 错误：直接引用具体路径
import Button from '@pkg/ui/src/components/button/index.tsx'
```

## 5. 质量检查清单

组件提交前必须完成以下检查：

- [ ] TypeScript 类型定义完整
- [ ] 单元测试覆盖率 ≥ 80%
- [ ] 通过 ESLint 检查（无 error）
- [ ] 通过 StyleLint 检查（无 error）
- [ ] 文档和示例已更新
- [ ] 变更日志已记录
- [ ] 代码审查（Code Review）通过

## 6. 快速决策流程

### 场景 1：新组件开发

1. 评估组件级别（基础UI/业务通用/页面组件）
2. 确定存放位置
3. 设计 API（参考声明式写法规范）
4. 开发 → 测试 → 文档 → 提交

### 场景 2：现有组件抽离

1. 检查是否满足抽离评估标准
2. 检查是否满足公共库组件要求
3. 迁移到对应 packages 目录
4. 更新引用路径
5. 补充测试和文档

### 场景 3：组件重构

1. 评估重构必要性
2. 制定向后兼容方案（或标记 Breaking Change）
3. 更新版本号（主版本号）
4. 更新文档和 CHANGELOG

## 7. 常见问题

**Q: 如何判断组件应该放在哪个级别？**

A: 使用以下决策树：

```
组件是否纯展示型（无业务逻辑）？
├── 是 → 基础 UI 组件（@pkg/ui）
└── 否 → 是否跨多个页面使用？
    ├── 是 → 业务通用组件（@pkg/core）
    └── 否 → 页面组件（页面目录）
```

**Q: 声明式写法和命令式写法如何选择？**

A: 以下情况优先声明式：
- 配置项超过 5 个
- 需要组合多个子组件
- 需要提供插槽自定义
- 状态需要外部控制

**Q: 组件测试覆盖率如何计算？**

A: 使用以下命令：

```bash
# admin 目录
cd admin
pnpm test:unit --coverage

# 查看覆盖率报告
cat coverage/lcov-report/index.html
```

## 8. 参考资源

- [AGENTS.md - 组件开发规范章节](../../AGENTS.md)
- [Vue 3 组件开发最佳实践](https://vuejs.org/guide/components/)
- [TypeScript 组件类型定义指南](https://www.typescriptlang.org/docs/handbook/2/everyday-types.html)
