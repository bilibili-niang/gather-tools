import { defineStore } from 'pinia'
import { ref, computed } from 'vue'

/**
 * 主题类型
 */
export type ThemeType = 'light' | 'dark' | 'auto'

const DEFAULT_THEME: ThemeType = 'light'

/**
 * 同步从 localStorage 获取初始主题
 */
const getInitialTheme = (): ThemeType => {
  try {
    const saved = localStorage.getItem('app-theme')
    return (saved as ThemeType) || DEFAULT_THEME
  } catch {
    return DEFAULT_THEME
  }
}

/**
 * 主题 Store
 * 管理应用的主题状态,支持浅色、深色和自动模式
 */
export const useThemeStore = defineStore('theme', () => {
  /**
   * 当前主题
   */
  const currentTheme = ref<ThemeType>(getInitialTheme())

  /**
   * 是否为深色模式
   */
  const isDark = computed(() => {
    if (currentTheme.value === 'auto') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches
    }
    return currentTheme.value === 'dark'
  })

  /**
   * 主题图标
   */
  const themeIcon = computed(() => {
    switch (currentTheme.value) {
      case 'light':
        return 'mdi-white-balance-sunny'
      case 'dark':
        return 'mdi-weather-night'
      case 'auto':
        return 'mdi-theme-light-dark'
      default:
        return 'mdi-white-balance-sunny'
    }
  })

  /**
   * 主题名称
   */
  const themeName = computed(() => {
    switch (currentTheme.value) {
      case 'light':
        return '浅色模式'
      case 'dark':
        return '深色模式'
      case 'auto':
        return '跟随系统'
      default:
        return '浅色模式'
    }
  })

  /**
   * 设置主题
   */
  function setTheme(theme: ThemeType) {
    currentTheme.value = theme
    localStorage.setItem('app-theme', theme)
  }

  /**
   * 切换主题
   * 循环切换: light -> dark -> light
   */
  function toggleTheme() {
    const nextTheme = currentTheme.value === 'light' ? 'dark' : 'light'
    setTheme(nextTheme)
  }

  return {
    currentTheme,
    isDark,
    themeIcon,
    themeName,
    setTheme,
    toggleTheme
  }
})
