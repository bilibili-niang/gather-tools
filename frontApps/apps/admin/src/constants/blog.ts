/**
 * 博客分类字典
 *
 * 2026-11-04 契约治理（C02）：BLOG_CATEGORIES 真源迁入 @zandian/contracts（前后端共享契约包，
 * 与后端 config/blogEnums.ts 同源），re-export 维持既有导入路径零改动；
 * 展示用名称派生函数留在此处。
 */
import { BLOG_CATEGORIES } from '@zandian/contracts'

export { BLOG_CATEGORIES } from '@zandian/contracts'
export type { BlogCategoryKey } from '@zandian/contracts'

export const blogCategoryName = (key: string | null | undefined): string =>
  BLOG_CATEGORIES.find((c) => c.key === key)?.name ?? ''
