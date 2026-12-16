/**
 * E2 明暗模式：settings.theme（light/dark/system）为唯一数据源（F5 配置层）。
 * 应用机制复用宿主 @pkg/styles 的 html[theme] 属性变量体系；
 * system 模式跟随 prefers-color-scheme，系统切换即时响应；
 * 'theme-change' 事件供 G6 canvas 等非 CSS 渲染层重绘取色（与宿主 @pkg/utils 同名约定）。
 */
import { ref } from 'vue'

export type ThemeSetting = 'light' | 'dark' | 'system'
export type ResolvedTheme = 'light' | 'dark'

export const resolvedTheme = ref<ResolvedTheme>('light')

let currentSetting: ThemeSetting = 'system'

const media =
  typeof window !== 'undefined' && 'matchMedia' in window
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : null

function resolve(setting: ThemeSetting): ResolvedTheme {
  if (setting === 'system') return media?.matches ? 'dark' : 'light'
  return setting
}

function apply(mode: ResolvedTheme): void {
  resolvedTheme.value = mode
  document.documentElement.setAttribute('theme', mode)
  window.dispatchEvent(new Event('theme-change'))
}

/** 启动时从 settings 恢复（mount 前调用，避免首帧错色）；system 模式注册系统监听 */
export async function initThemeFromSettings(): Promise<void> {
  const res = await window.codeScope?.config.get({ scope: 'settings' })
  currentSetting = (res?.values.theme as ThemeSetting) ?? 'system'
  apply(resolve(currentSetting))
  media?.addEventListener('change', () => {
    if (currentSetting === 'system') apply(resolve('system'))
  })
}

/** 设置中心切换主题：即时生效并写回 settings（单一数据源，不落 localStorage） */
export async function setTheme(setting: ThemeSetting): Promise<void> {
  currentSetting = setting
  apply(resolve(setting))
  await window.codeScope?.config.set({ scope: 'settings', patch: { theme: setting } })
}
