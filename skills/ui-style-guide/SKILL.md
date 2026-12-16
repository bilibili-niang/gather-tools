---
name: ui-style-guide
description: 板报/画报风格UI约束。Invoke when 新建组件/页面/样式时。风格参照 example/demo1，与项目现有CSS变量系统兼容。约束: 组件需多层叠加+纹理背景; 配色优先 --ice-color-* 但可加装饰色; 布局用CSS Grid+clamp()响应式; 边框用dotted/dashed装饰线。
---

# ui-style-guide（板报/画报风格UI约束）

## When to use

- 新建组件时
- 新建页面时
- 修改组件样式时
- 需要统一UI风格时

## When NOT to use

- 修改现有CSS变量定义（变量系统已定）
- 纯技术性样式修复（用 `style-writing`）
- 查变量值（用 `css-variable-reference`）

## Source of truth

- `example/demo1/` — 风格参照案例
- `frontApps/packages/ui/src/styles/settings.scss` — 项目CSS变量定义
- `AGENTS.md §7.3` — 样式约束规则

## 强制阅读

- `style-writing` — SCSS/CSS 工程规范，所有板报页面必须遵守（禁止硬编码、禁止行内样式、禁止类名缩写、嵌套遵循 DOM 等）
- `css-variable-reference` — 项目 CSS 变量速查，颜色/阴影/圆角/间距/字体值必须引用此处变量

## 关键补充规则

### 工程约束（来自 style-writing，板报场景必须遵守）

1. **禁止行内样式**：TSX / Vue 模板中禁止 `style="..."` / `:style` / `style={{...}}` / `bodyStyle` / `listStyle` 等，必须用 `class + .scss`。
2. **禁止类名缩写**：严禁 `&__xxx` / `&-xxx` / `&_xxx` / `&--xxx`，类名必须完整书写。
3. **嵌套遵循 DOM**：SCSS 嵌套层级必须与实际 DOM 嵌套一致，不跨层、不借嵌套做命名空间。
4. **禁止 `--tw-*`**：Tailwind 内部变量，业务代码严禁引用。
5. **深浅色自适应**：使用 CSS 变量自动跟随主题，禁止手动写 `[theme='dark']`。

### 组件级局部变量

板报/画报风允许在组件/页面级别定义语义化局部变量（如 `--board-paper`、`--board-accent`），但其值**必须引用已有 CSS 变量**，禁止硬编码新颜色。详见 `style-writing` §4 例外。

### 命名空间

板报页面私有组件建议统一加 `ice-` 前缀，如 `ice-board-card`、`ice-board-list`。

### 历史变量迁移

若遇到 `--v-theme-*` / `--v-color-*`，应优先迁移到 `--ice-color-*` / `--color-text-*`，详见 `css-variable-reference` P2。

---

## 一、组件风格约束（多层叠加）

### 1.1 基础结构：三层叠加

每个视觉组件必须包含三层结构：

```
┌─────────────────────────────┐
│ 纹理层 (background-image)   │  ← 噪点/纹理图
├─────────────────────────────┤
│ 混合层 (mix-blend-mode)     │  ← 颜色叠加效果
├─────────────────────────────┤
│ 内容层 (z-index)            │  ← 实际内容
└─────────────────────────────┘
```

### 1.2 组件模板

```scss
// ✅ 正确：三层叠加结构
.board-component {
  // 第一层：纹理背景
  background-color: var(--ice-color-bg-300);
  background-image: var(--ui-texture);
  background-blend-mode: soft-light;
  background-attachment: fixed;

  // 第二层：装饰边框
  border: 2px solid var(--color-border-base);
  position: relative;

  // 装饰线（dotted）
  &::before {
    content: '';
    position: absolute;
    border-top: 3px dotted var(--ice-color-primary);
    // 或 border-left: 3px dotted var(--ice-color-primary);
  }

  // 第三层：内容
  &-content {
    position: relative;
    z-index: 1;
  }
}
```

### 1.3 装饰元素规范

| 装饰类型 | 写法 | 用途 |
|---------|------|------|
| 虚线分隔 | `border-top: 3px dotted var(--ice-color-primary)` | 区域分隔 |
| 实线边框 | `border: 2px solid var(--color-border-base)` | 容器边框 |
| 纹理背景 | `background-image: var(--ui-texture)` | 背景装饰 |
| 混合模式 | `mix-blend-mode: multiply/lighten` | 颜色叠加 |
| 渐变叠加 | `linear-gradient(to right, transparent 20%, var(--accent))` | 强调效果 |

---

## 二、变量使用风格

### 2.1 优先级规则

```
1. --ice-color-*        → 主色、背景色、文本色（必须用）
2. --color-text-*       → 文本颜色（必须用）
3. --color-border-*     → 边框颜色（必须用）
4. --ui-*               → 组件通用变量（推荐用）
5. --radius-*           → 圆角（必须用）
6. --spacing-*          → 间距（必须用）
```

### 2.2 新增装饰变量（板报风格）

在组件级别可新增以下装饰变量：

```scss
// 组件级装饰变量（不污染全局）
.board-component {
  // 强调色（用于装饰线、hover效果）
  --accent: var(--ice-color-primary);

  // 纹理图（可选，组件自定义）
  --texture: url('xxx.png');

  // 过渡时间
  --transition: 0.3s;

  // 混合模式
  --blend-mode: soft-light;
}
```

### 2.3 禁止事项

| 禁止 | 替代 |
|------|------|
| 硬编码 `#1677ff` | `var(--ice-color-primary)` |
| 硬编码 `rgba(0,0,0,0.5)` | `color-mix(in srgb, var(--xxx) 50%, transparent)` |
| 自创 `--my-color` | 使用 `--ice-color-*` |
| 直接用 `red/green/blue` | `var(--ice-color-danger/success/primary)` |

---

## 三、配色风格

### 3.1 基础配色方案

```
背景色: var(--ice-color-bg-300)      → 容器背景
强调色: var(--ice-color-primary)     → 装饰线、hover
文本色: var(--color-text-base)       → 主要文本
次要文本: var(--color-text-secondary) → 次要信息
边框色: var(--color-border-base)     → 实线边框
```

### 3.2 板报风格配色

在基础配色上，可叠加以下装饰色：

```scss
// 组件级强调色（用于装饰线、图标背景）
.board-component {
  --accent: var(--ice-color-primary);

  // 或自定义强调色（遵循色板规则）
  // --accent: var(--ice-color-primary-600);
}
```

### 3.3 深浅色适配

```scss
// ✅ 正确：使用现有变量自动适配
.board-component {
  background: var(--ice-color-bg-300);
  color: var(--color-text-base);
}

// ❌ 错误：手动写 [theme='dark']
[theme='dark'] .board-component {
  background: #1f1f1f;
}
```

---

## 四、布局风格

### 4.1 基础布局

```scss
// ✅ CSS Grid + clamp() 响应式
.board-layout {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
  gap: clamp(16px, 2vw, 32px);
  padding: clamp(24px, 3vw, 48px);
}

// ✅ Flex 布局
.board-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 16px 0;
  border-bottom: 3px dotted var(--ice-color-primary);
}
```

### 4.2 响应式规则

```scss
// 使用 clamp() 实现响应式
padding: clamp(16px, 2vw, 32px);    // 间距
font-size: clamp(12px, 1.5vw, 16px); // 字号
width: clamp(280px, 30vw, 400px);   // 宽度
```

### 4.3 边框装饰布局

```scss
// 板报风格：虚线分隔 + 实线边框
.board-section {
  // 实线外边框
  border: 2px solid var(--color-border-base);

  // 内部虚线分隔
  &-header {
    border-bottom: 3px dotted var(--ice-color-primary);
    padding-bottom: 12px;
  }

  &-content {
    padding: 16px;
  }
}
```

---

## 五、组件示例

### 5.1 卡片组件

```scss
.board-card {
  // 纹理背景
  background-color: var(--ice-color-bg-300);
  background-image: var(--ui-texture);
  background-blend-mode: soft-light;

  // 边框
  border: 2px solid var(--color-border-base);
  border-radius: var(--radius-md);

  // 装饰线
  &::before {
    content: '';
    position: absolute;
    top: 0;
    left: 24px;
    right: 24px;
    border-top: 3px dotted var(--ice-color-primary);
  }

  // 内容
  &-header {
    padding: 16px 24px;
    border-bottom: 1px solid var(--color-border-split);
  }

  &-body {
    padding: 16px 24px;
  }

  // Hover效果
  transition: box-shadow var(--duration-normal) var(--ease-default);
  &:hover {
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1);
  }
}
```

### 5.2 列表项组件

```scss
.board-list-item {
  display: flex;
  align-items: center;
  padding: 12px 16px;
  border-bottom: 1px solid var(--color-border-split);

  // 左侧装饰点
  &::before {
    content: '';
    display: block;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--ice-color-primary);
    margin-right: 12px;
  }

  // Hover效果
  transition: background var(--duration-fast) var(--ease-default);
  &:hover {
    background: var(--ui-bg-hover);
  }

  // 文本
  &-text {
    color: var(--color-text-base);
    font-size: 14px;
  }
}
```

---

## Checklist

- [ ] **三层叠加**：纹理层 + 混合层 + 内容层
- [ ] **变量优先**：颜色/间距/圆角全部使用CSS变量
- [ ] **装饰边框**：用 `dotted/dashed` 做装饰线
- [ ] **响应式**：使用 `clamp()` 实现响应式
- [ ] **深浅色适配**：使用现有变量，不手动写 `[theme]`
- [ ] **组件级变量**：新增装饰变量不污染全局
- [ ] **混合模式**：适当使用 `mix-blend-mode` 增强视觉效果
- [ ] **过渡动画**：使用 `var(--duration-*)` 和 `var(--ease-*)`

---

## 常见错误

| 错误 | 修复 |
|------|------|
| 硬编码颜色 | 改 `var(--ice-color-*)` |
| 硬编码间距 | 改 `var(--spacing-*)` 或 `clamp()` |
| 手动写 `[theme='dark']` | 使用现有变量自动适配 |
| 组件无纹理背景 | 添加 `background-image: var(--ui-texture)` |
| 无装饰边框 | 添加 `border: 2px solid var(--color-border-base)` |
| 无虚线分隔 | 添加 `border-top: 3px dotted var(--ice-color-primary)` |

---

## 真实范例

### ✅ 好例（参照demo1风格）

```scss
// board-card 组件
.ice-board-card {
  background-color: var(--ice-color-bg-300);
  background-image: var(--ui-texture);
  background-blend-mode: soft-light;
  border: 2px solid var(--color-border-base);
  position: relative;

  &::before {
    content: '';
    position: absolute;
    top: 0;
    left: 24px;
    right: 24px;
    border-top: 3px dotted var(--ice-color-primary);
  }

  &-header {
    padding: 16px 24px;
    color: var(--color-text-base);
    border-bottom: 1px solid var(--color-border-split);
  }

  &-body {
    padding: 16px 24px;
  }
}
```

### ❌ 反例

```scss
// ❌ 硬编码颜色
.card { background: #1f1f1f; }

// ❌ 硬编码间距
.card { padding: 16px; }

// ❌ 手动写 [theme='dark']
[theme='dark'] .card { background: #1f1f1f; }

// ❌ 无装饰元素
.card { border: 1px solid #ccc; }
```
