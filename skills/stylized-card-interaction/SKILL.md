---
name: stylized-card-interaction
description: 风格化卡片的主题色、hover 背景、固定尺寸内容切换与平滑过渡规范。开发卡片翻面、展开详情、故事阅读、摘要/详情切换、悬浮强调或卡片交互动画时使用；涉及卡片状态切换时必须加载。
---

# 风格化卡片交互

## 何时使用

- 新建或修改带主题色的内容卡片
- 实现卡片悬浮、翻面、展开摘要或故事详情
- 在固定高度卡片内切换两个内容状态
- 处理卡片交互动画、过渡时间、焦点与可访问性

## 强制阅读

- `AGENTS.md` §1：C 端体验优先、动效不得突变
- `style-writing`：CSS 变量、完整类名、禁止行内样式
- `css-variable-reference`：主题、背景、边框和过渡变量
- `ui-style-guide`：板报/画报风组件装饰规则（适用时）

## 设计目标

卡片应在主题色、悬浮反馈和状态切换中保持稳定：外层尺寸不跳变，内容切换有明确方向，背景与强调色服务信息层级，而不是干扰阅读。

## 结构约定

### 固定尺寸双内容面

适用于“摘要 -> 故事/详情 -> 摘要”切换。

```text
卡片外层（尺寸、边框、hover、主题色）
├── 摘要面（标题、概览、展开按钮）
└── 详情面（标题、完整内容、收起按钮）
```

1. 卡片外层只负责尺寸、背景、边框、主题色与 hover。
2. 摘要面和详情面都定位在卡片内部同一视口，使用 `inset: 0`。
3. 正文溢出时只让详情面内部滚动；禁止正文撑高外层卡片。
4. 内容面必须有独立、完整的类名，例如 `.feature-card__summary-face`、`.feature-card__detail-face`。

## 动画边界

### 外层与内层职责分离

- 外层卡片的入场动画和内部内容切换禁止共用 `opacity` 或 `transform`。
- 列表初次滚动入场可作用于列表容器；若必须逐项入场，入场完成后不要再让该规则参与卡片交互状态。
- 展开、收起只修改内部内容面；不要在 `is-expanded` 中修改卡片外层的 `opacity`。
- 卡片 hover 只作用于卡片外层的轻微位移、阴影和背景装饰层。

### 过渡时间与方向

- 普通 hover：`150–200ms`。
- 内容面切换：`220–280ms`，优先使用 `var(--ease-in-out)`。
- 同一次切换中，摘要面向上轻移淡出，详情面从下方轻移淡入；位移使用一个现有间距变量，避免明显滑动。
- `prefers-reduced-motion: reduce` 下关闭过渡，直接切换状态。

```scss
.feature-card__summary-face,
.feature-card__detail-face {
  transition: opacity var(--default-transition-duration) var(--ease-in-out),
    transform var(--default-transition-duration) var(--ease-in-out),
    visibility 0s linear var(--default-transition-duration);
}
```

时间可在页面局部变量中统一定义，例如 `--card-transition-duration`，但值必须引用已有动画变量或使用项目允许的时长值。

## 内容面可见性

1. 默认摘要面可见、可交互；详情面不可见、不可交互。
2. 展开后摘要面淡出并禁用点击；详情面淡入并启用点击。
3. 不要将 `display: none` 与 opacity/transform 过渡混用。`display: none` 会中断动画，并容易在快速切换时留下空白卡片。
4. `visibility` 用于在过渡结束后阻止不可见面被聚焦，`pointer-events: none` 用于阻止鼠标交互。
5. 不要给包含当前焦点按钮的祖先设置 `aria-hidden="true"`。若需要严格的焦点管理，展开后将焦点移到收起按钮，收起后将焦点还给展开按钮。

## 主题色

1. 卡片主题色通过预定义修饰类映射，例如 `.feature-card--accent-danger`，禁止 TSX/Vue 行内 `style` 注入颜色变量。
2. 局部变量仅作为语义别名，值必须来自已有变量：

```scss
.feature-card--accent-danger {
  --card-accent: var(--ice-color-danger);
}
```

3. 主题色用于左侧竖线、日期/图标强调、小标题、按钮文本和轻量背景叠加；不要同时染色整块正文。
4. 主题色背景应使用已有透明度变量或 `color-mix()`，保证浅色和深色主题可读。

## Hover 背景效果

1. 使用卡片伪元素作为背景装饰层，内容面高于伪元素。
2. hover 时只提升轻微背景叠加和阴影，避免全背景强色填充导致正文难读。
3. 背景装饰层必须 `pointer-events: none`，不得遮挡按钮。
4. hover 不改变卡片宽高，不修改网格轨道，不移动相邻卡片。

```scss
.feature-card {
  position: relative;
  overflow: hidden;
  background-color: var(--ice-color-bg-300);
  border: 1px solid var(--color-border-base);
  transition: transform var(--default-transition-duration) var(--ease-out),
    box-shadow var(--default-transition-duration) var(--ease-out);
}

.feature-card::before {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(to right, transparent, var(--card-accent));
  opacity: 0;
  pointer-events: none;
  transition: opacity var(--default-transition-duration) var(--ease-out);
}

.feature-card:hover {
  transform: translateY(-2px);
  box-shadow: var(--ui-glass-shadow-hover);
}

.feature-card:hover::before {
  opacity: 0.1;
}
```

## 实施前检查

- [ ] 卡片高度由外层稳定约束，详情内容不会改变网格位置。
- [ ] 外层入场动画和内层状态切换不争夺同一 `opacity/transform`。
- [ ] 不使用 `display: none` 打断内容面过渡。
- [ ] 主题色来自预定义修饰类和项目 CSS 变量。
- [ ] hover 只提供轻量反馈，不导致文字对比度下降或布局变化。
- [ ] 展开与收起按钮可访问，隐藏面不会截获点击或保留错误焦点。
- [ ] 已考虑 `prefers-reduced-motion`。

## 常见故障

| 现象 | 常见原因 | 修复方向 |
|---|---|---|
| 展开或收起后卡片空白 | 外层入场动画与内容面切换同时改 opacity/transform | 将入场动画与卡片交互分层，外层不参与状态切换 |
| 过渡突然中断 | 切换时使用 display:none | 使用 opacity、visibility、pointer-events 管理内容面 |
| 控制台提示 aria-hidden 焦点错误 | 将仍有焦点按钮的父层设为 aria-hidden | 移除该 aria-hidden，并在状态切换时转移焦点 |
| hover 后文字难读 | 背景强调层不透明度过高 | 降低叠加层透明度，保持正文使用基础文本色 |
| 卡片网格跳动 | 详情内容参与正常文档流或外层高度不稳定 | 使用固定外层尺寸与绝对定位内容面 |
