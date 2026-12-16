/**
 * 元数据扩展位（share_item.extraMeta / share_film.extraMeta）统一口径（2026-12-10 作品详情页需求）
 *
 * 背景：作品详情页要展示分类外的演职员、片长、语言，此前这些字段既没采集也没落库。
 * 为避免给 tmdbMeta / share_item / share_film 加列（三张表都已有关注度高的 JSON 扩展位），
 * 统一写到 extraMeta 的固定键下，读写两侧共用本文件的键名与提取函数。
 *
 * 写入纪律（与既有 extraMeta 使用方 sizeHint/author/publisher 一致）：键级浅合并、只补缺失键，
 * 不覆盖已有值——管理员人工改过的演职员不应被后续自动刮削冲掉。
 */
import type { TmdbMetaColumn } from '@/schema/share/Share'

/** 演职员（结构同 tmdbMeta.credits） */
export const CREDITS_EXTRA_KEY = 'credits'
/** 片长分钟数（movie runtime / tv 单集时长） */
export const RUNTIME_EXTRA_KEY = 'runtime'
/** 语言名称数组（zh-CN） */
export const LANGUAGES_EXTRA_KEY = 'spokenLanguages'
/** 原始语言 ISO 639-1 */
export const ORIGINAL_LANGUAGE_EXTRA_KEY = 'originalLanguage'
/** TMDB 合集名（既有键，历史写入方沿用） */
export const COLLECTION_NAME_EXTRA_KEY = 'collectionName'

/**
 * TmdbMetaColumn → extraMeta 增量（只含有值的键；无任何值返回 null）
 * 供 share_item（条目）与 share_film（作品头行）两处写入共用。
 */
export function buildExtraMetaFromTmdbMeta(meta: TmdbMetaColumn | null | undefined): Record<string, unknown> | null {
  if (!meta) return null
  const extra: Record<string, unknown> = {}
  if (meta.collectionName) extra[COLLECTION_NAME_EXTRA_KEY] = meta.collectionName
  const credits = meta.credits
  if (credits && ((credits.cast?.length ?? 0) > 0 || (credits.crew?.length ?? 0) > 0)) extra[CREDITS_EXTRA_KEY] = credits
  if (Number(meta.runtime) > 0) extra[RUNTIME_EXTRA_KEY] = Number(meta.runtime)
  if (Array.isArray(meta.spokenLanguages) && meta.spokenLanguages.length) extra[LANGUAGES_EXTRA_KEY] = meta.spokenLanguages
  if (meta.originalLanguage) extra[ORIGINAL_LANGUAGE_EXTRA_KEY] = meta.originalLanguage
  return Object.keys(extra).length ? extra : null
}

/** 从 extraMeta 读取演职员（读路径统一入口，兼容 film 行与条目行） */
export function readCreditsFromExtra(extra: Record<string, unknown> | null | undefined): {
  cast: Array<{ id: number; name: string; character: string; profilePath: string | null; order: number }>
  crew: Array<{ id: number; name: string; job: string; department: string; profilePath: string | null }>
} | null {
  const value = extra?.[CREDITS_EXTRA_KEY] as { cast?: unknown[]; crew?: unknown[] } | undefined
  if (!value || typeof value !== 'object') return null
  const cast = Array.isArray(value.cast) ? value.cast : []
  const crew = Array.isArray(value.crew) ? value.crew : []
  if (!cast.length && !crew.length) return null
  return { cast: cast as any[], crew: crew as any[] }
}

/** 读取片长（分钟） */
export function readRuntimeFromExtra(extra: Record<string, unknown> | null | undefined): number | null {
  const v = Number(extra?.[RUNTIME_EXTRA_KEY])
  return Number.isFinite(v) && v > 0 ? v : null
}

/** 读取语言名称数组 */
export function readLanguagesFromExtra(extra: Record<string, unknown> | null | undefined): string[] | null {
  const v = extra?.[LANGUAGES_EXTRA_KEY]
  return Array.isArray(v) && v.length ? (v as string[]) : null
}
