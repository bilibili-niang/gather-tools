/**
 * 文件类型 icon 映射（纯函数，可单测）
 *
 * 两级来源：
 * 1. tab 场景：直接持有运行时修正后的 ViewerKind（tab.kind），一一对应
 * 2. 首页 MRU 场景：只有文件名 → viewerKindForFile 静态路由，
 *    且 text 家族里把代码类文件细分为 code（复用 typeFamilyForFile，不重复维护扩展名清单）
 */
import { typeFamilyForFile, viewerKindForFile, type ViewerKind } from '@/viewers/registry'

export type IconKind =
  | 'text'
  | 'code'
  | 'markdown'
  | 'csv'
  | 'sheet'
  | 'word'
  | 'xmind'
  | 'pdf'
  | 'image'
  | 'media'
  | 'model'
  | 'binary'

/** ViewerKind 是 IconKind 的子集（多出 code 细分） */
export function iconForKind(kind: ViewerKind): IconKind {
  return kind
}

/** 文件名 → icon 类型（首页列表/无 kind 场景） */
export function iconForFile(name: string): IconKind {
  const kind = viewerKindForFile(name)
  if (kind === 'text' && typeFamilyForFile(name) === 'code') return 'code'
  return kind
}

/** 徽章型 icon 的字母标（badge=true 时渲染），symbol 型无字母 */
export const ICON_BADGE: Partial<Record<IconKind, string>> = {
  markdown: 'M',
  csv: 'CSV',
  sheet: 'XLS',
  word: 'DOC',
  pdf: 'PDF',
}

/** badge=false 的 symbol 型（路径绘制），其余默认走徽章矩形 */
export const ICON_SYMBOL: Partial<Record<IconKind, true>> = {
  text: true,
  code: true,
  xmind: true,
  image: true,
  media: true,
  model: true,
  binary: true,
}
