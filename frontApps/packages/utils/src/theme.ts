import { PREFIX_CLS, colorThemes } from '@pkg/config'

export type ThemeMode = 'dark' | 'light'

const THEME_KEY = `${PREFIX_CLS}-theme-mode`
const PRIMARY_KEY = `${PREFIX_CLS}-theme-primary-color`
const LEGACY_THEME_KEY = 'theme'

export const getThemeMode = (): ThemeMode => {
  return (document.documentElement.getAttribute('theme') as ThemeMode) || 'light'
}

export const setThemeMode = (mode: ThemeMode) => {
  const root = document.documentElement
  // 标记切换中，避免过渡与动画导致闪烁
  root.setAttribute('data-theme-switching', 'true')
  root.setAttribute('theme', mode)
  localStorage.setItem(THEME_KEY, mode)
  dispatchThemeChange()
  // 下一帧移除标记，再保留少许延迟确保样式稳定
  requestAnimationFrame(() => {
    setTimeout(() => {
      root.removeAttribute('data-theme-switching')
    }, 180)
  })
}

export const getPrimaryColor = (): string => {
  return document.documentElement.getAttribute('primary-color') || 'blue'
}

export const setPrimaryColor = (key: string) => {
  const root = document.documentElement
  root.setAttribute('data-theme-switching', 'true')
  root.setAttribute('primary-color', key)
  localStorage.setItem(PRIMARY_KEY, key)
  dispatchThemeChange()
  requestAnimationFrame(() => {
    setTimeout(() => {
      root.removeAttribute('data-theme-switching')
    }, 120)
  })
}

export const initTheme = () => {
  const saved = (localStorage.getItem(THEME_KEY) || localStorage.getItem(LEGACY_THEME_KEY) || 'light') as ThemeMode
  document.documentElement.setAttribute('theme', saved)
  localStorage.setItem(THEME_KEY, saved)
  localStorage.removeItem(LEGACY_THEME_KEY)

  // 存量清洗：色板收缩/改名后，本地存的 key 可能已无对应主题块，回退默认蓝
  const savedPrimary = localStorage.getItem(PRIMARY_KEY)
  const candidate = savedPrimary || document.documentElement.getAttribute('primary-color') || 'blue'
  const initialPrimary = colorThemes.some(({ key }) => key === candidate) ? candidate : 'blue'
  document.documentElement.setAttribute('primary-color', initialPrimary)
  if (savedPrimary && savedPrimary !== initialPrimary) {
    localStorage.setItem(PRIMARY_KEY, initialPrimary)
  }

  if ((import.meta as any)?.env?.DEV) validatePrimaryColorPalette()

  dispatchThemeChange()
}

export const dispatchThemeChange = () => {
  window.dispatchEvent(new Event('theme-change'))
}

/**
 * dev-only：校验 colorThemes 每个 key 都能命中 theme.scss 的
 * `[primary-color='<key>']` 块。两侧漂移会导致点击色块后属性变了
 * 但没有任何 CSS 规则匹配、页面主题色不动（历史 bug）。
 * 注意被删 key 会回退到 ui/settings.scss 的默认蓝而非空值，
 * 所以这里按 colors.ts 登记的期望值精确比对，而不是判空。
 */
let paletteValidated = false
export const validatePrimaryColorPalette = () => {
  if (paletteValidated || typeof document === 'undefined') return
  paletteValidated = true
  const initial = getPrimaryColor()
  const broken = colorThemes.filter(({ key, value }) => {
    document.documentElement.setAttribute('primary-color', key)
    const resolved = getComputedStyle(document.documentElement).getPropertyValue('--ice-color-primary').trim()
    return resolved.toLowerCase() !== value.toLowerCase()
  })
  document.documentElement.setAttribute('primary-color', initial)
  if (broken.length) {
    console.error(
      `[theme] 主题色 key 与 theme.scss 不匹配（无 [primary-color] 块或色值不符，点击不会生效）: ${broken
        .map(({ key }) => key)
        .join(', ')}`
    )
  }
}