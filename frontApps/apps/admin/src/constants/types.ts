/** 状态标签配置（带颜色；labelKey = i18n key，渲染经 tagText() 解析，label 保留 zh 兜底与 parity 校验） */
export type StatusTagConfig = Record<string, { label: string; labelKey?: string; color: string }>
