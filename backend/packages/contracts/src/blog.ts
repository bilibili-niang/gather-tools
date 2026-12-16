/**
 * 博客域契约（前后端单一真源）
 *
 * 迁移自：backend/apps/crossPlatformBackend/src/config/blogEnums.ts 与
 *        frontApps/apps/admin/src/constants/blog.ts（2026-10-15 对齐掘金改造引入的双端人工同步）。
 * 分类为平台固定枚举，不建表；keys/name 派生函数与守卫留各端（blogCategoryName / isBlogCategory）。
 */

export const BLOG_CATEGORIES = [
  { key: 'resource', name: '网盘资源' },
  { key: 'tutorial', name: '教程' },
  { key: 'tech', name: '技术分享' },
  { key: 'product', name: '产品动态' },
  { key: 'essay', name: '随笔' }
] as const

export type BlogCategoryKey = (typeof BLOG_CATEGORIES)[number]['key']
