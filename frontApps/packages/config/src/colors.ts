/**
 * 可选主题色清单
 *
 * key 必须与 `@pkg/styles/src/theme.scss` 中 `[primary-color='<key>']`
 * 选择器一一对应（Tailwind 色板命名）；value 取自该文件里的
 * `--ice-color-primary` 值，仅用于选择面板的色块预览。
 * 两侧不一致会导致切换后无任何 CSS 匹配、页面主题色不动。
 */
export const colorThemes = [
  { key: 'slate', value: '#64748b', label: '岩灰' },
  { key: 'red', value: '#ef4444', label: '红' },
  { key: 'orange', value: '#f97316', label: '橙' },
  { key: 'amber', value: '#f59e0b', label: '琥珀' },
  { key: 'yellow', value: '#eab308', label: '黄' },
  { key: 'lime', value: '#84cc16', label: '青柠' },
  { key: 'green', value: '#22c55e', label: '绿' },
  { key: 'emerald', value: '#10b981', label: '翡翠' },
  { key: 'teal', value: '#14b8a6', label: '蓝绿' },
  { key: 'cyan', value: '#06b6d4', label: '青' },
  { key: 'sky', value: '#0ea5e9', label: '天蓝' },
  { key: 'blue', value: '#3b82f6', label: '蓝' },
  { key: 'indigo', value: '#6366f1', label: '靛蓝' },
  { key: 'violet', value: '#8b5cf6', label: '紫罗兰' },
  { key: 'purple', value: '#a855f7', label: '紫' },
  { key: 'fuchsia', value: '#d946ef', label: '紫红' },
  { key: 'pink', value: '#ec4899', label: '粉' },
  { key: 'rose', value: '#f43f5e', label: '玫红' },
]
