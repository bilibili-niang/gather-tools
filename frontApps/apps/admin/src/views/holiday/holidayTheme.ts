// 节日主色映射的唯一来源：类名机制（--holiday-accent 由 index.scss 的
// .holiday-page__card--accent-* 规则按主题变量赋值，主题切换自动联动）。
// hero 区与卡片共用同一张类名映射表，保证同节日主色一致。
const FESTIVAL_ACCENT_CLASSES: Record<string, string> = {
  元旦: 'holiday-page__card--accent-danger',
  春节: 'holiday-page__card--accent-danger',
  元宵节: 'holiday-page__card--accent-warning',
  清明节: 'holiday-page__card--accent-success',
  劳动节: 'holiday-page__card--accent-teal',
  端午节: 'holiday-page__card--accent-success',
  七夕节: 'holiday-page__card--accent-pink',
  中秋节: 'holiday-page__card--accent-warning',
  重阳节: 'holiday-page__card--accent-orange',
  国庆节: 'holiday-page__card--accent-danger',
  中秋: 'holiday-page__card--accent-warning',
  国庆: 'holiday-page__card--accent-danger'
}

export function getAccentClass(name: string): string {
  return FESTIVAL_ACCENT_CLASSES[name] || 'holiday-page__card--accent-primary'
}
