---
name: css-variable-reference
description: 项目全局 CSS 自定义属性速查（P0/P1/P2 三级，130+ 变量）。Invoke when 编写 .scss/.css 文件、查颜色/阴影/圆角/间距/字体/动画值。严禁硬编码颜色/阴影/圆角,必须用 CSS 变量;严禁混用 Sass 变量与 CSS 变量;颜色透明度统一用 color-mix(in srgb, var(--xxx) N%, transparent),严禁 rgba(var(--xxx),α)。
---

# CSS Variable Reference Skill

> 项目全局 CSS 自定义属性速查与使用指南

## 概述

本项目前端运行时存在多套 CSS 自定义属性（CSS Variables），所有样式编写**必须引用这些变量**，禁止硬编码颜色值。本 Skill 提供完整的变量清单和使用规范。

## 变量总览

### 变量体系选择指南

项目有两套变量体系，根据风格场景选择：

| 场景 | 变量体系 | 示例 |
|------|---------|------|
| 通用管理后台、表格、表单 | `--ice-color-*` | `background: var(--ice-color-bg-300)` |
| 手绘涂鸦风格页面 | `--doodle-*`（⚠️ 见下方警示） | `background: var(--doodle-paper)` |
| 不确定时 | 问用户 | — |

**注意**：两套变量**不要混用**。同一个组件/页面应保持风格一致。

> ⚠️ **`--doodle-*` 幽灵变量警告（2026-09-09 实测）**：本文件 P2 列出的 `--doodle-*` 全系变量
> （`--doodle-paper` / `--doodle-ink` / `--doodle-marker-*` / `--doodle-jitter-*` / `--doodle-shadow-*` /
> `--doodle-radius` / `--doodle-transition` / `--doodle-border-*` 等）**全仓无任何定义文件**，
> 只有 `@pkg/ui` 的 `doodle-decorations` 组件和 `views/demo/doodle-test` 在裸引用。
> 按此写 doodle 页面**必然渲染失败**。如需 doodle 风格：先在页面级定义局部变量
> （值引用 `--ice-color-*` / `--color-text-*`，参考 `views/landing/index.scss` 的 `--board-*` 做法），
> 再使用。见 `style-writing` §4 局部变量例外。

---

### P0 — 必须使用的核心变量

#### 文本颜色 `--color-text-*`
| 变量 | 值 | 用途 |
|------|-----|------|
| `--color-text-base` | `rgba(0, 0, 0, 0.87)` | 主文本、标题、正文 |
| `--color-text-secondary` | `rgba(0, 0, 0, 0.6)` | 次要文本、说明文字、placeholder |
| `--color-text-tertiary` | `rgba(0, 0, 0, 0.5)` | 三级文本、辅助信息 |
| `--color-text-disabled` | `rgba(0, 0, 0, 0.38)` | 禁用状态文本 |

#### 边框颜色 `--color-border-*`
| 变量 | 值 | 用途 |
|------|-----|------|
| `--color-border-base` | `#e5e4e4` | 主边框、输入框边框、表格边框 |
| `--color-border-secondary` | `#f2f5f7` | 次边框、卡片内分割 |
| `--color-border-split` | `#edf0f2` | 分割线 |

#### ICE UI 背景色 `--ice-color-bg-*`
| 变量 | 值 | 视觉 | 用途 |
|------|-----|------|------|
| `--ice-color-bg-50` | `#fdfdfd` | 最浅白 | 特殊区域底色 |
| `--ice-color-bg-100` | `#fcfcfc` | 极浅 | 页面底色变体 |
| `--ice-color-bg-200` | `#fafafa` | 浅灰 | **页面背景（推荐）** |
| `--ice-color-bg-300` | `#ffffff` | 纯白 | **卡片/容器背景（推荐）** |
| `--ice-color-bg-400` | `#f6f6f6` | 灰 | 悬浮层背景 |
| `--ice-color-bg-500` | `#f2f2f2` | 中灰 | 深色区块 |
| `--ice-color-bg-800` | `#dee2e6` | 深灰 | 深色背景（表头等） |

#### ICE UI 主色调 `--ice-color-primary-*`
| 变量 | 值 | 用途 |
|------|-----|------|
| `--ice-color-primary` / `-500` | `#3b82f6` | **主按钮、链接、选中态** |
| `--ice-color-primary-50` | `#eff6ff` | 主色极浅背景（标签、高亮行） |
| `--ice-color-primary-100` | `#dbeafe` | 主色浅背景 |
| `--ice-color-primary-300` | `#93c5fd` | 主色中浅（次要链接） |
| `--ice-color-primary-600` | `#2563eb` | 主色深（hover 态） |
| `--ice-color-primary-700` | `#1d4ed8` | 主色更深（active 态） |
| `--ice-color-primary-01 ~ -09` | `rgba(59,130,246, 0.1~0.9)` | 主色透明度阶梯（遮罩、渐变） |

#### 危险色 `--ice-color-danger-*`
| 变量 | 值 | 用途 |
|------|-----|------|
| `--ice-color-danger` | `#eb2f06` | 删除、错误、警告 |
| `--ice-color-danger-hover` | `rgba(235, 47, 6, 0.7)` | hover 态 |
| `--ice-color-danger-active` | `#cf1322` | active 态 |

---

### P1 — UI 组件与布局变量

#### UI 基础 `--ui-*`
| 变量 | 值 | 用途 |
|------|-----|------|
| `--ui-bg` | `#ffffff` | 组件默认背景 |
| `--ui-bg-hover` | `rgba(0,0,0,0.03)` | hover 背景 |
| `--ui-bg-lighten-2` | `#f7f7f7` | 浅灰背景区 |
| `--ui-bg-lighten-4` | `#f2f2f2` | 更深灰背景 |
| `--ui-popup-bg` | `#fff` | 弹出层背景 |
| `--ui-text` | `rgba(0,0,0,0.87)` | UI 文本色 |
| `--ui-border-color` | `#e5e4e4` | UI 边框色 |

#### Glass 效果 `--ui-glass-*`（⚠️ 幽灵变量，全仓无定义，禁止使用）

> 2026-09-09 实测：以下 8 个变量在 `packages/styles` / `packages/ui` 中**均无定义**，引用会渲染为空。
> 卡片阴影请改用已定义的 `--ui-shadow-soft` / `--ui-shadow-soft-hover`（见下表）。

~~下表为历史文档，实际不存在：~~

| 变量 | 误记值 | 替代方案 |
|------|-----|------|
| `--ui-glass-bg` | `#ffffff` | 用 `--ui-bg` |
| `--ui-glass-bg-hover` | `#f7f7f7` | 用 `--ui-bg-lighten-2` |
| `--ui-glass-bg-active` | `#f2f2f2` | 用 `--ui-bg-lighten-4` |
| `--ui-glass-blur` | `0px` | 直接写 `backdrop-filter` |
| `--ui-glass-border` | `#e5e4e4` | 用 `--ui-border-color` |
| `--ui-glass-border-strong` | `#d9d9d9` | 无，需新增定义后再用 |
| `--ui-glass-shadow` | `0 4px 12px …` | **用 `--ui-shadow-soft`** |
| `--ui-glass-shadow-hover` | `0 6px 16px …` | **用 `--ui-shadow-soft-hover`** |

#### 阴影 `--ui-shadow-*`（✅ 已定义，来源 `packages/ui/src/styles/settings.scss`，深浅色各一套）
| 变量 | 值 | 用途 |
|------|-----|------|
| `--ui-shadow-soft` | `0 0 4px rgba(15,23,42,0.2)` | 柔和阴影 |
| `--ui-shadow-soft-hover` | `0 0 6px rgba(15,23,42,0.25)` | 柔和 hover |
| `--ui-overlay-soft` | `rgba(15,23,42,0.12)` | 遮罩层 |

#### 圆角 `--radius-*`
| 变量 | 值 | px | 用途 |
|------|-----|----|------|
| `--radius-sm` | `0.25rem` | 4px | 小圆角（输入框、标签） |
| `--radius-md` | `0.375rem` | 6px | 中圆角（按钮、小卡片） |
| `--radius-lg` | `0.5rem` | 8px | 大圆角（卡片、弹窗） |
| `--radius-xl` | `0.75rem` | 12px | 超大圆角（对话框） |

#### 文本尺寸 `--text-*`
| 变量 | 值 | px | 用途 |
|------|-----|----|------|
| `--text-xs` | `0.75rem` | 12px | 辅助文字、标注 |
| `--text-sm` | `0.875rem` | 14px | 次要文字、说明 |
| `--text-base` | `1rem` | 16px | 正文（默认） |
| `--text-lg` | `1.125rem` | 18px | 小标题 |
| `--text-xl` | `1.25rem` | 20px | 标题 |
| `--text-2xl` | `1.5rem` | 24px | 大标题 |
| `--text-4xl` | `2.25rem` | 36px | 展示标题 |

每个尺寸都有对应的行高变量：`--text-xs--line-height`、`--text-sm--line-height` 等。

#### 字体 `--font-*`
| 变量 | 值 | 用途 |
|------|-----|------|
| `--font-sans` | `ui-sans-serif, system-ui, sans-serif, ...` | 默认字体族 |
| `--font-mono` | `ui-monospace, ...` | 等宽字体 |
| `--font-weight-medium` | `500` | 中粗 |
| `--font-weight-semibold` | `600` | 半粗 |
| `--font-weight-bold` | `700` | 粗体 |

#### 过渡动画
| 变量 | 值 | 用途 |
|------|-----|------|
| `--default-transition-duration` | `150ms` | 默认过渡时长 |
| `--default-transition-timing-function` | `cubic-bezier(0.4, 0, 0.2, 1)` | 默认缓动函数 |
| `--ease-out` | `cubic-bezier(0, 0, 0.2, 1)` | 缓出 |
| `--ease-in-out` | `cubic-bezier(0.4, 0, 0.2, 1)` | 缓入缓出 |

#### 其他
| 变量 | 值 | 用途 |
|------|-----|------|
| `--blur-sm` | `8px` | 小模糊 |
| `--blur-md` | `12px` | 中模糊 |
| `--spacing` | `0.25rem` (4px) | 基础间距单位 |
| `--ice-modal-offset-top` | `100px` | Modal 顶部偏移 |
| `--ice-modal-offset-extra` | `160px` | Modal 额外偏移 |

---

### P2 — 兼容性变量（新代码勿用）

#### `--v-color-*` 系列
与 `--ice-color-bg-*` 完全对称（bg-50 ~ bg-950）。历史遗留，已在代码中出现但**新代码不应再引入**。

```scss
// ❌ 新代码不要这样写
background: var(--v-color-bg-200);

// ✅ 使用 ice 对应变量
background: var(--ice-color-bg-200);
```

#### `--v-theme-*` 系列
与 `--ice-color-*` / `--color-text-*` 对应。历史遗留，**新代码不应再引入**。若在维护历史页面时遇到，应迁移到 ice 变量体系：

```scss
// ❌ 历史遗留写法（如 error/403 页面）
background: rgb(var(--v-theme-surface));
color: rgb(var(--v-theme-on-surface));

// ✅ 迁移到 ice 变量
background: var(--ice-color-bg-300);
color: var(--color-text-base);
```

---

### 禁止使用

| 前缀 | 说明 |
|------|------|
| `--tw-*` | Tailwind CSS 内部变量，自动生成，业务代码严禁引用 |

---

## 颜色透明度处理

CSS 变量存的是完整颜色字符串（如 `#fcfcfc`、`rgba(0,0,0,0.6)`），**不能**直接用 `rgba(var(--xxx), α)` 加透明度——浏览器会丢弃整条规则。

### 决策顺序

1. **先查项目是否已有透明度阶梯变量**（如 `--ice-color-primary-01 ~ -09`、`--ice-color-danger-hover` 等）→ 直接用
2. 没有现成阶梯 → 用 `color-mix(in srgb, var(--xxx) N%, transparent)`
3. 永远不要用 `rgba(var(--xxx), α)` / 硬编码 `rgba(R, G, B, α)`

### 常用映射

| 想要的 α | `color-mix` 百分比 | 示例 |
|---|---|---|
| 0.95 | 95% | `color-mix(in srgb, var(--ice-color-bg-100) 95%, transparent)` |
| 0.8  | 80% | `color-mix(in srgb, var(--ice-color-bg-100) 80%, transparent)` |
| 0.5  | 50% | `color-mix(in srgb, var(--color-text-base) 50%, transparent)` |
| 0.12 | 12% | `color-mix(in srgb, var(--color-text-base) 12%, transparent)` |

### 完整示例

```scss
// ❌ 错误：rgba 第一个参数不接受颜色字符串，整条规则会被浏览器丢弃
.topbar {
  background: rgba(var(--ice-color-bg-100), 0.8);
}

// ✅ 正确：用 color-mix，alpha 0.8 → 80%
.topbar {
  background: color-mix(in srgb, var(--ice-color-bg-100) 80%, transparent);
}

// ✅ 主色透明度有现成阶梯，优先使用
.tag {
  background: var(--ice-color-primary-02);  // 等价 rgba(主色, 0.2)
}
```

### 浏览器支持

`color-mix()` 属于 CSS Color Module Level 5，Chrome 111+ / Safari 16.2+ / Firefox 113+（2023 起），admin 后台与小程序 H5 完全覆盖。

---

## 常用模式速查

### 卡片样式
```scss
.my-card {
  background: var(--ice-color-bg-300);
  border: 1px solid var(--color-border-base);
  border-radius: var(--radius-lg);
  box-shadow: var(--ui-shadow-soft);
  transition: box-shadow 0.2s var(--ease-out);

  &:hover {
    box-shadow: var(--ui-shadow-soft-hover);
  }
}
```

### 表格行
```scss
.table-row {
  border-bottom: 1px solid var(--color-border-split);
  color: var(--color-text-base);

  &:hover {
    background: var(--ui-bg-hover);
  }
}
```

### 主按钮
```scss
.btn-primary {
  background: var(--ice-color-primary);
  color: #fff;
  border-radius: var(--radius-md);

  &:hover {
    background: var(--ice-color-primary-600);
  }

  &:active {
    background: var(--ice-color-primary-700);
  }
}
```

### 危险操作
```scss
.btn-danger {
  color: var(--ice-color-danger);

  &:hover {
    color: var(--ice-color-danger-hover);
  }

  &:active {
    color: var(--ice-color-danger-active);
  }
}
```

### 输入框
```scss
.my-input {
  background: var(--ui-bg);
  border: 1px solid var(--color-border-base);
  border-radius: var(--radius-sm);
  color: var(--color-text-base);
  font-size: var(--text-sm);

  &::placeholder {
    color: var(--color-text-secondary);
  }

  &:focus {
    border-color: var(--ice-color-primary);
  }

  &:disabled {
    color: var(--color-text-disabled);
    background: var(--ice-color-bg-100);
  }
}
```

### 标签/徽章
```scss
.badge {
  background: var(--ice-color-primary-50);
  color: var(--ice-color-primary-600);
  border-radius: var(--radius-sm);
  font-size: var(--text-xs);
}
```

---

## 手绘涂鸦风模式速查

> ⚠️ 以下示例中的 `--doodle-*` 变量**当前全仓无定义**（见顶部警示框）。
> 示例保留的是「形态写法」（dashed 边框、位移 hover 等）；落地时必须先在页面级定义
> `--board-*` 局部变量（参考 `views/landing/index.scss`），把示例中的 `--doodle-xxx`
> 换成你定义的局部变量，否则渲染为空。

### 手绘卡片
```scss
.doodle-card {
  background: var(--doodle-paper);
  border: 2px dashed var(--doodle-border-color);
  border-radius: var(--doodle-radius);
  box-shadow: var(--doodle-shadow-md);
  transition: var(--doodle-transition);

  &:hover {
    box-shadow: var(--doodle-shadow-hover);
    transform: translate(1px, 1px);
  }

  &:active {
    box-shadow: none;
    transform: translate(2px, 2px) scale(0.98);
  }
}
```

### 手绘按钮
```scss
.doodle-btn {
  background: var(--doodle-ink);
  color: var(--doodle-paper);
  border: 2px dashed var(--doodle-border-color);
  border-radius: var(--doodle-radius);
  font-weight: 600;
  box-shadow: var(--doodle-shadow-sm);
  transition: var(--doodle-transition);

  &:hover {
    box-shadow: var(--doodle-shadow-md);
    transform: translate(1px, 1px);
  }

  &:active {
    box-shadow: none;
    transform: translate(2px, 2px);
  }
}

// 强调按钮（红色标记笔）
.doodle-btn-accent {
  background: var(--doodle-marker-red);
  color: var(--doodle-paper);
  box-shadow: 3px 3px 0px var(--doodle-marker-teal);
}
```

### 手绘输入框
```scss
.doodle-input {
  background: var(--doodle-paper);
  border: 2px dashed var(--doodle-border-color);
  border-radius: var(--doodle-radius);
  color: var(--doodle-ink);
  font-family: var(--font-sans);

  &::placeholder {
    color: color-mix(in srgb, var(--doodle-ink) 45%, transparent);
  }

  &:focus {
    outline: none;
    box-shadow: var(--doodle-shadow-focus);
  }
}
```

### 手绘标签
```scss
.doodle-tag {
  background: var(--doodle-marker-yellow);
  color: var(--doodle-ink);
  border-radius: var(--doodle-radius);
  font-size: var(--text-xs);
  padding: 2px 8px;
  transform: rotate(-1deg);
}
```

### 装饰元素

```scss
// 胶带装饰
.doodle-tape::before {
  content: '';
  position: absolute;
  width: 60px;
  height: 20px;
  background: color-mix(in srgb, var(--doodle-marker-yellow) 70%, transparent);
  transform: rotate(-3deg);
  top: -10px;
  left: 20px;
}

// 咖啡渍装饰
.doodle-coffee-stain::after {
  content: '';
  position: absolute;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  border: 2px solid color-mix(in srgb, var(--doodle-ink) 10%, transparent);
  bottom: 10px;
  right: 10px;
}

// 笔记本横线背景
.doodle-notebook-lines {
  background-image: repeating-linear-gradient(
    transparent,
    transparent 31px,
    color-mix(in srgb, var(--doodle-marker-teal) 20%, transparent) 31px,
    color-mix(in srgb, var(--doodle-marker-teal) 20%, transparent) 32px
  );
}

// 红色页边线
.doodle-margin-line::before {
  content: '';
  position: absolute;
  left: 60px;
  top: 0;
  bottom: 0;
  width: 2px;
  background: color-mix(in srgb, var(--doodle-marker-red) 30%, transparent);
}
```

---

## 调色板速查

### Blue 色阶 `--color-blue-*`
| 变量 | 用途 |
|------|------|
| `--color-blue-50` | 最浅蓝背景 |
| `--color-blue-500` | 标准 blue |
| `--color-blue-600` | 深 blue（hover） |

### Gray 色阶 `--color-gray-*`
| 变量 | 用途 |
|------|------|
| `--color-gray-50` | 最浅灰 |
| `--color-gray-200` | 浅灰背景 |
| `--color-gray-300` | 中浅灰 |
| `--color-gray-500` | 中灰 |
| `--color-gray-600` | 深灰文本 |
| `--color-gray-700` | 更深灰 |
| `--color-gray-800` | 很深灰 |
| `--color-gray-900` | 最深灰 |

---

## 手绘涂鸦风（Hand-Drawn Doodle）变量参考

> 当项目采用手绘涂鸦风格时，使用以下变量体系。完整设计系统见 `.docs/style.md`。

### 颜色变量

| 变量名 | 值 | 用途 |
|--------|-----|------|
| `--doodle-paper` | `#fffef5` | 笔记本纸张背景 |
| `--doodle-paper-alt` | `#f8f7f0` | 辅助纸张色 |
| `--doodle-ink` | `#2c2c2c` | 墨黑主色（文本、边框） |
| `--doodle-marker-red` | `#ff6b6b` | 红色标记笔 |
| `--doodle-marker-teal` | `#4ecdc4` | 蓝绿标记笔 |
| `--doodle-marker-yellow` | `#ffd93d` | 黄色标记笔 |

### 阴影变量

| 变量名 | 值 | 用途 |
|--------|-----|------|
| `--doodle-shadow-sm` | `2px 2px 0px #4ecdc4` | 小硬偏移阴影 |
| `--doodle-shadow-md` | `3px 3px 0px #4ecdc4` | 中硬偏移阴影 |
| `--doodle-shadow-lg` | `4px 4px 0px #4ecdc4` | 大硬偏移阴影 |
| `--doodle-shadow-hover` | `6px 6px 0px #4ecdc4` | 悬停阴影 |
| `--doodle-shadow-focus` | `2px 2px 0px #ffd93d` | 聚焦阴影 |

### 边框变量

| 变量名 | 值 | 用途 |
|--------|-----|------|
| `--doodle-border-width` | `2px` | 标准边框宽度 |
| `--doodle-border-color` | `#2c2c2c` | 标准边框颜色 |
| `--doodle-border-style` | `dashed` | 手绘虚线边框 |
| `--doodle-radius` | `0.25rem` | 统一小圆角 |

### 动画变量

| 变量名 | 值 | 用途 |
|--------|-----|------|
| `--doodle-transition` | `all 200ms ease-in-out` | 标准过渡 |
| `--doodle-jitter-hover` | `translate(1px, 1px) rotate(-1deg)` | hover 微旋转+位移 |
| `--doodle-jitter-active` | `translate(2px, 2px) scale(0.98)` | active 按纸反馈 |
| `--doodle-jitter-rotate` | `rotate(-1deg)` | 装饰元素微旋转 |

**动画规则**：
- hover 必须有 **位移 + 微旋转**（制造手绘颤动感）
- active 必须有 **更大位移 + 缩放**（模拟按纸反馈）
- 旋转角度范围：`-2deg ~ 2deg`，不要过度
- 禁止平滑无位移的过渡（会显得太"精确"）

### 装饰组件

使用 `DoodleDecorations` 组件添加装饰元素：

```vue
<script setup>
import { DoodleDecorations } from '@pkg/ui'
</script>

<template>
  <DoodleDecorations tape pin coffee />
</template>
```

**组件属性**：

| 属性 | 类型 | 默认值 | 说明 |
|------|------|--------|------|
| `tape` | `boolean` | `false` | 显示胶带 |
| `tapeWidth` | `number` | `80` | 胶带宽度 |
| `tapeRotate` | `number` | `-3` | 胶带旋转角度 |
| `tapePosition` | `string` | `'top-left'` | 胶带位置 |
| `pin` | `boolean` | `false` | 显示图钉 |
| `pinSize` | `number` | `32` | 图钉尺寸 |
| `pinPosition` | `string` | `'top-right'` | 图钉位置 |
| `coffee` | `boolean` | `false` | 显示咖啡渍 |
| `coffeeSize` | `number` | `60` | 咖啡渍尺寸 |
| `coffeePosition` | `string` | `'bottom-right'` | 咖啡渍位置 |
| `wavy` | `boolean` | `false` | 显示波浪线 |
| `star` | `boolean` | `false` | 显示星星 |

**位置选项**：`top-left` / `top-right` / `bottom-left` / `bottom-right`

### 使用示例

```scss
// 使用变量定义手绘卡片
.doodle-card {
  background: var(--doodle-paper);
  border: var(--doodle-border-width) var(--doodle-border-style) var(--doodle-border-color);
  border-radius: var(--doodle-radius);
  box-shadow: var(--doodle-shadow-md);
  transition: var(--doodle-transition);

  &:hover {
    box-shadow: var(--doodle-shadow-hover);
    transform: var(--doodle-jitter-hover);
  }

  &:active {
    transform: var(--doodle-jitter-active);
    box-shadow: none;
  }
}
  }
}

// 使用标记笔颜色
.doodle-accent {
  color: var(--doodle-marker-red);
  border-color: var(--doodle-marker-teal);
}
```

### 与现有变量体系的关系

手绘涂鸦风变量（`--doodle-*`）是**风格层变量**，与通用设计令牌（`--ice-color-*`）并行：

- 通用场景：使用 `--ice-color-*` 体系
- 手绘风格：**先在页面级定义局部变量**（值引用已有 `--ice-color-*` / `--color-text-*`），见顶部警示框；`--doodle-*` 全系当前无定义
- 可通过 CSS 变量覆盖实现风格切换

```scss
// ✅ 正确示例：页面级局部变量覆盖（先定义再使用，参考 views/landing/index.scss 的 --board-* 做法）
[data-style="doodle"] {
  --board-paper: var(--ice-color-bg-100);   // 纸色背景（引用已定义变量）
  --board-ink: var(--color-text-base);      // 墨色文本（引用已定义变量）
  box-shadow: var(--ui-shadow-soft);        // 阴影用已定义的 --ui-shadow-*
}
```

---

## 注意事项

1. **完整变量清单**见 `.docs/06-09/全局CSS变量清单.md`（含所有 130+ 变量的精确值）
2. **Sass 变量 `$xxx` 与 CSS 变量 `var(--xxx)` 是两套系统**：Sass 变量编译时替换，CSS 变量运行时解析。跨包场景下 Sass 变量可能不可用，优先使用 CSS 变量
3. 遇到 `Undefined variable $xxx` SCSS 编译错误时，将 `$xxx` 替换为具体值或对应的 `var(--css-var)`
4. 项目规则 AGENTS.md 的「CSS 变量使用规范」章节是权威约束，本 Skill 是辅助速查工具
5. **手绘涂鸦风**详细设计系统见 `.docs/style.md`，包含完整的 Token 字典、禁止项、模板和自检清单
