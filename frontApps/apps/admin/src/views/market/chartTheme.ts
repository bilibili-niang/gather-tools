/**
 * market 域 ECharts 主题色板（quotes/outlook 三个图表组件共享）
 *
 * ECharts 走 canvas 渲染，CSS 变量对它不生效——每次 render 前从 computedStyle
 * 读当前主题变量值，组装成 option 直接可用的色板；
 * 主题切换由 html[theme] 属性驱动（@/composables/theme applyTheme），切换时会派发
 * window 'theme-change' 事件，图表组件监听该事件重新 render 即可跟随。
 * 所引变量均为项目真实 token（theme.scss / variables/index.scss 已验证），不做兜底。
 */

export interface ChartThemePalette {
  isDark: boolean
  /** 主文字（tooltip 正文） */
  textBase: string
  /** 次要文字（轴刻度 / legend / visualMap 文字） */
  textSecondary: string
  /** 网格线 / 轴框线 */
  borderSplit: string
  /** tooltip 弹层背景 */
  bgPopup: string
  /** tooltip 弹层边框 */
  borderBase: string
  /** 图表画布所处卡片背景（热力图中性档等与容器同底色的场景） */
  bgCanvas: string
}

const cssVar = (name: string): string =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim()

export const getChartThemePalette = (): ChartThemePalette => ({
  isDark: document.documentElement.getAttribute('theme') === 'dark',
  textBase: cssVar('--color-text-base'),
  textSecondary: cssVar('--color-text-secondary'),
  borderSplit: cssVar('--color-border-split'),
  bgPopup: cssVar('--ice-color-bg-300'),
  borderBase: cssVar('--color-border-base'),
  bgCanvas: cssVar('--ice-color-bg-300')
})
