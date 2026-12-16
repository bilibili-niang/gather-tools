/**
 * 博客分类字典（2026-10-15 对齐掘金改造：分类为平台固定枚举，不建表）
 *
 * 2026-11-04 契约治理（C02）：BLOG_CATEGORIES 真源迁入 @zandian/contracts（shared/contracts，
 * 与前端 constants/blog.ts 共享单一真源），本文件 re-export 维持既有导入路径零改动；
 * keys/名称派生函数与守卫留在此处。
 */
import { BLOG_CATEGORIES } from '@zandian/contracts'
import type { BlogCategoryKey } from '@zandian/contracts'

export { BLOG_CATEGORIES } from '@zandian/contracts'
export type { BlogCategoryKey } from '@zandian/contracts'

export const BLOG_CATEGORY_KEYS: string[] = BLOG_CATEGORIES.map((c) => c.key)

export const blogCategoryName = (key: string | null | undefined): string =>
  BLOG_CATEGORIES.find((c) => c.key === key)?.name ?? ''

/** 分类是否合法（筛选/保存入参白名单） */
export const isBlogCategory = (key: string | null | undefined): key is BlogCategoryKey =>
  !!key && BLOG_CATEGORY_KEYS.includes(key)
