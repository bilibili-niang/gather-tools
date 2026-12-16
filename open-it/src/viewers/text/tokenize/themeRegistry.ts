/**
 * 代码区主题注册表（ADR-012 双槽：深浅模式各记忆一套）
 *
 * 精选集按需动态 import（每主题一个独立 chunk，未选用不进首屏）；
 * type 分组以 VS Code theme JSON 的 type 字段为准。
 */

export type CodeThemeId =
  | 'dark-plus'
  | 'one-dark-pro'
  | 'github-dark'
  | 'tokyo-night'
  | 'light-plus'
  | 'one-light'
  | 'github-light'
  | 'solarized-light'

export interface CodeThemeMeta {
  id: CodeThemeId
  name: string
  type: 'dark' | 'light'
}

export const CODE_THEMES: CodeThemeMeta[] = [
  { id: 'dark-plus', name: 'Dark+（内置）', type: 'dark' },
  { id: 'one-dark-pro', name: 'One Dark Pro', type: 'dark' },
  { id: 'github-dark', name: 'GitHub Dark', type: 'dark' },
  { id: 'tokyo-night', name: 'Tokyo Night', type: 'dark' },
  { id: 'light-plus', name: 'Light+（内置）', type: 'light' },
  { id: 'one-light', name: 'One Light', type: 'light' },
  { id: 'github-light', name: 'GitHub Light', type: 'light' },
  { id: 'solarized-light', name: 'Solarized Light', type: 'light' },
]

const LOADERS: Record<CodeThemeId, () => Promise<{ default: object }>> = {
  'dark-plus': () => import('@shikijs/themes/dark-plus'),
  'one-dark-pro': () => import('@shikijs/themes/one-dark-pro'),
  'github-dark': () => import('@shikijs/themes/github-dark'),
  'tokyo-night': () => import('@shikijs/themes/tokyo-night'),
  'light-plus': () => import('@shikijs/themes/light-plus'),
  'one-light': () => import('@shikijs/themes/one-light'),
  'github-light': () => import('@shikijs/themes/github-light'),
  'solarized-light': () => import('@shikijs/themes/solarized-light'),
}

export function themesByType(type: 'dark' | 'light'): CodeThemeMeta[] {
  return CODE_THEMES.filter((t) => t.type === type)
}

export function loadCodeThemeJson(id: CodeThemeId): Promise<object> {
  return LOADERS[id]().then((m) => m.default)
}
