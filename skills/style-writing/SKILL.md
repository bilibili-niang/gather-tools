---
name: style-writing
description: SCSS/CSS 样式书写规范。Invoke when 编写 .scss/.css 文件. 规则: 严禁硬编码颜色/阴影/圆角/间距,必须用 CSS 变量;严禁混用 Sass 变量与 CSS 变量;严禁跨包 SCSS 引用;严禁 rgba(var(--xxx),α) 写法,透明度统一用 color-mix();严禁 & 缩写类名(&__xxx/&-xxx);嵌套层级必须遵循 DOM 嵌套结构;prefix 命名空间 ice-。详细变量值参见 css-variable-reference。
---

# style-writing（样式书写规范）

## When to use

- 编写任何 .scss / .css 文件
- 改 antd 组件样式覆盖
- 改 UI 组件包 `@pkg/ui` 内部样式

## When NOT to use

- 查具体变量值（用 `css-variable-reference`）
- 设计系统本身改动（不在本 skill 范围）

## Source of truth

- AGENTS.md §7.3（样式约束，含 CSS 变量强约束）
- `skills/css-variable-reference`（变量清单）
- `packages/ui/src/styles/settings.scss`（变量定义）

## 强约束（Must Follow）

### 1. 严禁硬编码

| 类型 | 禁止写法 | 推荐 |
|------|---------|------|
| 颜色 | `#1677ff` / `rgb(...)` / `rgba(...)` | `var(--ice-color-primary)` 或 `var(--doodle-ink)` |
| 阴影 | `box-shadow: 0 2px 8px #0000001a` | `box-shadow: var(--ui-glass-shadow)` 或 `var(--doodle-shadow-md)` |
| 圆角 | `border-radius: 8px` | `border-radius: var(--radius-lg)` |
| 间距 | `padding: 16px` | 用 `--spacing` 倍数或 CSS 变量 |
| 字号 | `font-size: 14px` | `font-size: var(--text-sm)` |

**例外**：纯 `#fff` / `#000`（实际项目中也建议改用 `--ui-bg` / `--color-text-base`）。

### 2. 变量体系选择

项目有两套变量体系，根据场景选择：

#### 通用场景（管理后台、通用组件）→ 使用 `--ice-color-*`

```scss
.ice-component {
  background: var(--ice-color-bg-300);
  color: var(--color-text-base);
  border: 1px solid var(--color-border-base);
}
```

#### 手绘涂鸦风格 → 使用 `--doodle-*`

```scss
.doodle-component {
  background: var(--doodle-paper);
  color: var(--doodle-ink);
  border: 2px dashed var(--doodle-border-color);
  box-shadow: var(--doodle-shadow-md);
}
```

**选择依据**：
- 页面/组件需要手绘风格 → 用 `--doodle-*`
- 通用管理后台、表格、表单 → 用 `--ice-color-*`
- 不确定时 → 先问用户

### 3. 禁止 `--tw-*`

Tailwind 内部变量，**禁止**业务代码引用。

### 4. 禁止自创变量名

```scss
// ❌
--my-custom-color: #fafafa;

// ✅ 改用已有设计令牌
background: var(--ice-color-bg-200);
```

**例外**：允许在**组件/页面级别**定义语义化局部变量，但其值**必须引用已有 CSS 变量**，禁止硬编码新颜色。这类变量仅用于提升可读性或实现板报/画报风等局部风格，不得引入新的颜色值或设计令牌。

```scss
// ✅ 组件级语义化别名，值引用已有变量
.board-component {
  --board-paper: var(--ice-color-bg-100);
  --board-accent: var(--ice-color-primary);
  --board-text: var(--color-text-base);
}

// ❌ 仍禁止：自创变量且硬编码新颜色
.board-component {
  --my-bg: #f0f0f0;
}
```

### 4.1 颜色透明度：必须使用 `color-mix()`

CSS 变量里存的是完整颜色字符串（如 `#fcfcfc`、`rgba(0,0,0,0.6)`），**不能直接塞进 `rgba()` 第一个参数**。

| 写法 | 是否可用 | 说明 |
|------|---------|------|
| `rgba(var(--ice-color-bg-100), 0.8)` | ❌ **不工作** | `var()` 展开后是 `#fcfcfc`，`rgba(#fcfcfc, 0.8)` 不是合法 CSS 函数调用，整条规则被浏览器丢弃 |
| `color-mix(in srgb, var(--ice-color-bg-100) 80%, transparent)` | ✅ **推荐** | 取 80% 的目标色 + 20% 透明 → α = 0.8；支持任意 CSS 变量 / 颜色形式 |
| `rgb(var(--ice-color-bg-100-rgb) / 0.8)` | ⚠️ 仅当变量层提供 `*-rgb` 拆通道形式时可用 | 项目现行变量是完整颜色字符串，不适用 |
| `rgba(252, 252, 252, 0.8)` | ❌ 违反规则 1，硬编码颜色 | 主题切换失效 |

**写法对照**（百分比 = α × 100%）：

```scss
// ❌ 错误：rgba() 不接受颜色字符串作为第一个参数
background: rgba(var(--ice-color-bg-100), 0.8);
border: 1px solid rgba(var(--color-text-base), 0.12);

// ✅ 正确：用 color-mix(in srgb, <颜色> <百分比>, transparent)
background: color-mix(in srgb, var(--ice-color-bg-100) 80%, transparent);
border: 1px solid color-mix(in srgb, var(--color-text-base) 12%, transparent);
```

**已有透明度阶梯优先**：项目对部分主色已提供透明度变量，能直接用就直接用，不要再 `color-mix`：

```scss
// ✅ 主色 20% 透明已有现成变量，直接用
background: var(--ice-color-primary-02);

// ✅ bg-* 系列没有现成透明变量，用 color-mix
background: color-mix(in srgb, var(--ice-color-bg-100) 80%, transparent);
```

**浏览器支持**：Chrome 111+ / Safari 16.2+ / Firefox 113+（2023 起），admin 后台与小程序 H5 完全覆盖。

### 5. Sass 变量 vs CSS 变量

- **CSS 变量** (`var(--xxx)`)：运行时解析，**支持主题切换和覆盖**
- **Sass 变量** (`$xxx`)：编译时替换，**仅** `additionalData` 注入范围内可用
- **跨包 SCSS** 中 `$xxx` 可能不可用（注入链路问题）→ **优先** `var(--xxx)`
- 遇到 `Undefined variable` 编译错误 → 替换为具体值或 `var()`

### 6. 跨包 SCSS 严禁引用

- **禁止** 从 `@pkg/ui/src/styles/...` 路径直接 import
- 公共 SCSS 变量通过 `@pkg/styles/src/variables/index.scss` 暴露

### 7. 前缀命名空间

- ICE UI 组件库 CSS 前缀：`ice-`
- 例：`.ice-modal`、`.ice-btn`、`.ice-table`
- 业务页面私有组件也可加 `ice-` 前缀

### 8. 禁止行内样式（零容忍）

**TSX / Vue 模板中禁止任何形式的行内样式**：

| 类型 | 禁止写法 | 替代方式 |
|------|---------|---------|
| DOM 属性 | `style="..."`、`:style`、`style={{...}}` | `class` + `.scss` |
| 组件 API | `bodyStyle`、`listStyle`、`labelStyle` 等 | `class` + `:deep()` |
| 动态样式 | `:style="{ color: active ? 'red' : '' }"` | `.active { color: ... }` class 切换 |

**正确示例**：
```tsx
// ✅ Card 用 class + :deep() 控制
<Card class="my-card">
// .scss: .my-card { :deep(.ice-card-body) { padding: 16px; } }

// ✅ Transfer 用 :deep() 控制内部列表尺寸
<Transfer class="my-transfer">
// .scss: .my-transfer { :deep(.ice-transfer-list) { height: 400px; } }
```

**错误示例**：
```tsx
// ❌ bodyStyle 是行内样式的一种形式
<Card bodyStyle={{ padding: '16px' }}>
// ❌ listStyle 同理
<Transfer listStyle={{ width: '100%', height: '400px' }}>
```

### 9. 浅色/深色主题自适应

```scss
// ✅ 用 CSS 变量自动跟随主题
.ice-component {
  background: var(--ice-color-bg-300);
  color: var(--color-text-base);
}

// ❌ 手动写 [theme='dark'] 切换
[theme='dark'] .ice-component {
  background: #1f1f1f;
}
```

### 10. 禁止使用 `&` 缩写生成类名

**严禁使用 SCSS 的 `&` 嵌套来拼接/缩写类名，必须写完整的类名**：

“类名缩写”指的是用 `&` 拼接父选择器名生成新类名的写法，例如 `&__xxx`、`&-xxx`、`&_xxx`、`&--xxx` 等，全部禁止。

| 禁止的写法（类名缩写） | 正确写法（完整类名） |
|------------------------|----------------------|
| `&__inner { ... }`     | `.main-topbar__inner { ... }` |
| `&-item { ... }`       | `.nav-item { ... }` |
| `&_item { ... }`       | `.menu_item { ... }` |
| `&--active { ... }`    | `.btn--active { ... }` |

**原因**：完整类名便于全局搜索（Ctrl+F / Cmd+F），在排查样式问题时能快速定位类名出处；同时避免出现「在 SCSS 里搜不到 `.main-topbar__inner` 这个串」的情况。

**例外**：伪类选择器（`:hover`、`:focus`、`:active`、`:first-child` 等）和伪元素（`::before`、`::after`）允许使用 `&`，因为它们不是“生成新类名”，而是基于当前选择器追加状态/伪元素。

```scss
// ✅ 允许：& 用于伪类、伪元素
.button {
  &:hover { ... }
  &::after { ... }
}

// ❌ 禁止：& 用于拼接/缩写类名
.button {
  &-primary { ... }     // 应写为 .button-primary
  &__icon { ... }       // 应写为 .button__icon
  &_text { ... }        // 应写为 .button_text
  &--active { ... }     // 应写为 .button--active
}
```

### 11. 嵌套层级必须遵循 DOM 嵌套结构

**SCSS 的选择器嵌套层级必须与实际 DOM 的嵌套层级保持一致**，不允许：

- **跨层级扁平嵌套**：DOM 上是 `A > B > C`，但 SCSS 写成 `.a { .c {} }`，跳过中间层。
- **借嵌套强行作用域**：把所有子元素全部塞到根类下做“命名空间”，导致嵌套深度与 DOM 不一致。
- **嵌套深度 > DOM 深度**：用嵌套来制造选择器特异性，而非反映真实结构。

**原则**：

1. **能在 DOM 路径上找到的层级关系，才能在 SCSS 中嵌套**。
2. **DOM 上是兄弟/独立节点的元素，SCSS 中也必须是平级、独立的选择器**，不要塞到同一个父选择器下嵌套。
3. **嵌套只用来表达“父子/后代”关系**，不用来表达“逻辑归属”。
4. 嵌套层级建议 ≤ 3 层；超过 3 层通常说明 DOM 结构本身需要拆分组件，或样式应改为平铺写法。

**示例**：

假设 DOM 结构如下：

```html
<div class="main-layout">
  <header class="main-layout-header">
    <div class="main-layout-header-logo"></div>
  </header>
  <main class="main-layout-content"></main>
</div>
```

```scss
// ✅ 嵌套层级与 DOM 一致：layout > header > logo，content 与 header 平级
.main-layout {
  display: flex;

  .main-layout-header {
    height: 56px;

    .main-layout-header-logo {
      width: 120px;
    }
  }

  .main-layout-content {
    flex: 1;
  }
}

// ✅ 也可以全部平铺写（推荐，搜索更友好）
.main-layout { display: flex; }
.main-layout-header { height: 56px; }
.main-layout-header-logo { width: 120px; }
.main-layout-content { flex: 1; }

// ❌ 跨层级嵌套：DOM 上 logo 是 header 的子元素，不能直接挂在 .main-layout 下
.main-layout {
  .main-layout-header-logo { width: 120px; }
}

// ❌ 用 & 缩写 + 把所有子节点平铺到根下做“命名空间”：
//    既违反规则 10（类名缩写），也违反规则 11（嵌套层级与 DOM 不一致）
.main-layout {
  &-header { height: 56px; }
  &-header-logo { width: 120px; }
  &-content { flex: 1; }
}
```

### 12. 样式代码格式化

**编写或修改 SCSS/CSS 后，必须格式化样式代码**：

- 使用项目配置的格式化工具（如 Prettier + stylelint）对样式文件进行格式化
- 确保缩进、空格、换行、属性顺序等符合项目规范
- 格式化后再提交，避免样式文件出现格式混乱

## 常用模式速查

### 通用风格（管理后台）

#### 卡片
```scss
.ice-card {
  background: var(--ice-color-bg-300);
  border: 1px solid var(--color-border-base);
  border-radius: var(--radius-lg);
  box-shadow: var(--ui-glass-shadow);
  transition: box-shadow 0.2s var(--ease-out);

  &:hover {
    box-shadow: var(--ui-glass-shadow-hover);
  }
}
```

#### 按钮
```scss
.ice-btn-primary {
  background: var(--ice-color-primary);
  color: #fff;
  border-radius: var(--radius-md);

  &:hover { background: var(--ice-color-primary-600); }
  &:active { background: var(--ice-color-primary-700); }
}
```

#### 输入框
```scss
.ice-input {
  background: var(--ui-bg);
  border: 1px solid var(--color-border-base);
  border-radius: var(--radius-sm);
  color: var(--color-text-base);
  font-size: var(--text-sm);

  &::placeholder { color: var(--color-text-secondary); }
  &:focus { border-color: var(--ice-color-primary); }
  &:disabled {
    color: var(--color-text-disabled);
    background: var(--ice-color-bg-100);
  }
}
```

#### 表格行
```scss
.ice-table-row {
  border-bottom: 1px solid var(--color-border-split);
  color: var(--color-text-base);

  &:hover { background: var(--ui-bg-hover); }
}
```

### 手绘涂鸦风格

#### 卡片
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

#### 按钮
```scss
.doodle-btn {
  background: var(--doodle-ink);
  color: var(--doodle-paper);
  border: 2px dashed var(--doodle-border-color);
  border-radius: var(--doodle-radius);
  font-weight: 600;
  transition: var(--doodle-transition);
  box-shadow: var(--doodle-shadow-sm);

  &:hover {
    box-shadow: var(--doodle-shadow-md);
    transform: translate(1px, 1px);
  }

  &:active {
    box-shadow: none;
    transform: translate(2px, 2px);
  }
}
```

#### 输入框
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

#### 装饰元素
```scss
// 胶带装饰
.doodle-tape {
  &::before {
    content: '';
    position: absolute;
    width: 60px;
    height: 20px;
    background: color-mix(in srgb, var(--doodle-marker-yellow) 70%, transparent);
    transform: rotate(-3deg);
    top: -10px;
    left: 20px;
  }
}

// 咖啡渍装饰
.doodle-coffee-stain {
  &::after {
    content: '';
    position: absolute;
    width: 40px;
    height: 40px;
    border-radius: 50%;
    border: 2px solid color-mix(in srgb, var(--doodle-ink) 10%, transparent);
    bottom: 10px;
    right: 10px;
  }
}
```

## 自检命令

```bash
# 硬编码 hex 颜色
rg -n '#[0-9a-fA-F]{3,6}\b' admin/apps admin/packages

# 硬编码 rgba/rgb
rg -n 'rgba?\(\s*\d' admin/apps admin/packages

# box-shadow 硬编码
rg -n 'box-shadow:\s*[\d]' admin/apps admin/packages

# 错误的 rgba(var(--xxx), α) 写法（必须改 color-mix）
rg -n 'rgba\(\s*var\(--' admin/apps admin/packages

# border-radius 硬编码（应 var(--radius-*)）
rg -n 'border-radius:\s*\d+px' admin/apps admin/packages

# 禁止的 tw-* 引用
rg -n 'var\(--tw-' admin/apps admin/packages

# 自创变量名
rg -n -- '--my-|--custom-|--app-' admin/apps admin/packages
```

## 手绘涂鸦风（Hand-Drawn Doodle）风格指南

> 当项目需要手绘涂鸦风格时，遵循以下规范。详细设计系统见 `.docs/style.md`。

### 风格核心

- **笔记本纸张感**：奶白色背景 `#fffef5`，带蓝色横线和红色页边线
- **手绘线条**：虚线边框 `border-dashed` 模拟手绘笔触
- **不规则形态**：微妙旋转 `rotate(-1deg ~ 1deg)` 营造手工感
- **标记笔配色**：红 `#ff6b6b`、蓝绿 `#4ecdc4`、黄 `#ffd93d`
- **装饰元素**：胶带、图钉、回形针、咖啡渍等纸张装饰

### 颜色体系

| 角色 | 颜色值 | Tailwind 类 |
|------|--------|-------------|
| 主背景 | `#fffef5` | `bg-[#fffef5]` |
| 辅背景 | `#f8f7f0` | `bg-[#f8f7f0]` |
| 主文本 | `#2c2c2c` | `text-[#2c2c2c]` |
| 红标记 | `#ff6b6b` | `bg-[#ff6b6b]` / `text-[#ff6b6b]` |
| 蓝绿标记 | `#4ecdc4` | `shadow-[Npx_Npx_0px_#4ecdc4]` |
| 黄标记 | `#ffd93d` | `bg-[#ffd93d]` |

### Token 映射

#### 边框
```
宽度: border-2
颜色: border-[#2c2c2c]
圆角: rounded-sm（禁止 rounded-none / rounded-lg+）
样式: border-dashed（禁止 border-solid）
```

#### 阴影（硬偏移，非模糊）
```
小: shadow-[2px_2px_0px_#4ecdc4]
中: shadow-[3px_3px_0px_#4ecdc4]
大: shadow-[4px_4px_0px_#4ecdc4]
悬停: hover:shadow-[6px_6px_0px_#4ecdc4]
聚焦: focus:shadow-[2px_2px_0px_#ffd93d]
```

#### 交互效果
```
悬停位移: hover:translate-x-[1px] hover:translate-y-[1px]
过渡动画: transition-all duration-200 ease-in-out
按下状态: active:translate-x-[2px] active:translate-y-[2px] active:shadow-none
```

### 必须包含

**按钮**：
```scss
rounded-sm font-sans font-semibold border-2 border-dashed
transition-all duration-200 ease-in-out
```

**卡片**：
```scss
rounded-sm bg-[#fffef5] border-2 border-dashed border-[#2c2c2c]
shadow-[4px_4px_0px_#4ecdc4]
```

**输入框**：
```scss
rounded-sm border-2 border-dashed border-[#2c2c2c] bg-[#fffef5]
font-sans focus:outline-none
```

### 绝对禁止

| 禁止项 | 替代方案 |
|--------|----------|
| `bg-gradient-*` | 使用标记笔纯色 |
| `shadow-md/lg/xl` | 使用硬偏移阴影 `shadow-[Npx_Npx_0px_color]` |
| `font-mono` | 使用 `font-sans` |
| `backdrop-blur` | 纸张不透明 |
| `rounded-none` | 使用 `rounded-sm` |
| `rounded-lg/xl/2xl/full` | 使用 `rounded-sm` |
| `border-solid` | 使用 `border-dashed` |

### 动画与交互

**核心动效：微旋转 + 位移 jitter**

```scss
// hover: 微旋转 + 位移，制造手绘颤动感
&:hover {
  transform: var(--doodle-jitter-hover);
  box-shadow: var(--doodle-shadow-hover);
}

// active: 压平阴影 + 缩放，模拟按纸反馈
&:active {
  transform: var(--doodle-jitter-active);
  box-shadow: none;
}

// 通用过渡
transition: var(--doodle-transition);
```

**动画规则**：
- hover 必须有 **位移 + 微旋转**（`translate(1px, 1px) rotate(-1deg)`）
- active 必须有 **更大位移 + 缩放**（`translate(2px, 2px) scale(0.98)`）
- 旋转角度范围：`-2deg ~ 2deg`，不要过度
- 禁止平滑无位移的过渡（会显得太"精确"）
- 装饰元素（星星）使用 `doodle-twinkle` 动画，微旋转闪烁

### 装饰元素（SVG 组件）

使用 `@pkg/ui` 提供的 `DoodleDecorations` 组件：

```vue
<script setup>
import { DoodleDecorations } from '@pkg/ui'
</script>

<template>
  <!-- 胶带装饰（左上角） -->
  <DoodleDecorations tape tape-position="top-left" />

  <!-- 图钉装饰（右上角） -->
  <DoodleDecorations pin pin-position="top-right" />

  <!-- 咖啡渍装饰（右下角） -->
  <DoodleDecorations coffee coffee-position="bottom-right" />

  <!-- 组合使用 -->
  <DoodleDecorations
    tape
    tape-position="top-left"
    pin
    pin-position="top-right"
    coffee
    coffee-position="bottom-right"
  />
</template>
```

**装饰类型**：

| 装饰 | 属性 | 默认颜色 | 用途 |
|------|------|---------|------|
| 胶带 | `tape` | `--doodle-marker-yellow` | 卡片顶部固定感 |
| 图钉 | `pin` | `--doodle-marker-red` | 卡片/便签钉住感 |
| 咖啡渍 | `coffee` | `--doodle-ink` | 纸张生活气息 |
| 波浪线 | `wavy` | `--doodle-marker-red` | 文本强调下划线 |
| 星星 | `star` | `--doodle-marker-yellow` | 点缀装饰 |

**装饰放置原则**：
- 每个卡片最多 1-2 个装饰，不要堆砌
- 胶带适合"固定"卡片顶部
- 图钉适合"钉住"便签或重要卡片
- 咖啡渍适合页面角落，增加生活感

---

## Checklist

### 通用检查（所有样式必检）

- [ ] 颜色全部用 `var(--xxx)`
- [ ] **透明度用 `color-mix(in srgb, var(--xxx) N%, transparent)`，不用 `rgba(var(--xxx), α)`**
- [ ] 阴影/圆角/间距 全部 CSS 变量
- [ ] 无 `--tw-*` 引用
- [ ] 无自创变量名（组件级语义化别名除外，值必须引用已有变量）
- [ ] 跨包场景用 `var(--xxx)` 而非 `$xxx`
- [ ] 前缀 `ice-`（通用组件）或 `doodle-`（手绘风格组件）
- [ ] 主题自适应（用 CSS 变量，不写 `[theme='dark']`）
- [ ] **零行内样式**：无 `style={{}}`、`bodyStyle`、`listStyle` 等组件 API 样式属性
- [ ] **禁止类名缩写**：不使用 `&__xxx` / `&-xxx` / `&_xxx` / `&--xxx`，类名一律完整书写
- [ ] **嵌套遵循 DOM**：SCSS 嵌套层级与 DOM 嵌套一致，不跨层、不借嵌套做命名空间

### 风格选择检查

- [ ] **通用场景**：使用 `--ice-color-*` 体系
- [ ] **手绘风格**：使用 `--doodle-*` 体系
- [ ] 不确定风格时已询问用户

### 手绘涂鸦风专项检查（仅手绘风格组件）

- [ ] 使用虚线边框 `border-dashed`（禁止 `border-solid`）
- [ ] 使用奶白纸张背景 `var(--doodle-paper)`（禁止纯白 `#fff`）
- [ ] 使用墨黑主色 `var(--doodle-ink)`（禁止蓝色 `--ice-color-primary`）
- [ ] 使用硬偏移阴影 `var(--doodle-shadow-*)`（禁止模糊阴影 `--ui-glass-shadow`）
- [ ] 使用小圆角 `var(--doodle-radius)`（禁止 `rounded-lg` 及以上）
- [ ] 悬停有位移效果 `translate(1px, 1px)`
- [ ] 按下有缩放效果 `scale(0.98)`
- [ ] 无渐变效果（`bg-gradient-*`）
- [ ] 无等宽字体（`font-mono`）
- [ ] 无模糊效果（`backdrop-blur`）

## 真实范例

### ✅ 好例
- [packages/ui/src/components/menu/index.scss](file:///Z:/frontAndBehind/frontApps/packages/ui/src/components/menu/index.scss) — CSS 变量选中态
- [packages/ui/src/styles/settings.scss](file:///Z:/frontAndBehind/frontApps/packages/ui/src/styles/settings.scss) — 变量定义

### ❌ 反例

```scss
// ❌ 硬编码颜色
.btn { color: #1677ff; }
.btn { background: rgba(0, 0, 0, 0.5); }

// ❌ 硬编码阴影
.card { box-shadow: 0 2px 8px #0000001a; }

// ❌ 硬编码圆角
.btn { border-radius: 8px; }

// ❌ 自创变量
.my-color { --my-color: #fafafa; }
```

## 常见错误

| 错误 | 修复 |
|------|------|
| 硬编码颜色 | 改 CSS 变量 |
| 自创 `--my-color` | 找已有 `--ice-color-*` |
| `box-shadow: 0 2px 8px #000` | 改 `var(--ui-glass-shadow)` |
| 跨包 `@import '@pkg/ui/src/styles/...'` | 改 `@pkg/styles` |
| 用 `h()` 渲染 DOM + 内联样式 | 改 TSX + class |
