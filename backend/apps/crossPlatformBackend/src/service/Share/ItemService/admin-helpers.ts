/**
 * ItemService 管理端纯函数工具（条目管理后台用，零 DB 依赖可单测）
 *
 * .test/crossPlatformBackend/unit/service/share-item-admin.test.ts 直测本文件——
 * 仓储纪律约束下逻辑放 Service，但「重键冲突判定 / evidence 并集合并 / 枚举白名单」
 * 这类纯决策抽出来，单测不连库即可覆盖。
 */
import { itemGroupKey, normalizeItemTitle } from '@/service/Share/shared/itemGroupKey'
import { MAX_EVIDENCE_PATHS } from '@/service/Share/shared/workEvidence'
export { MAX_EVIDENCE_PATHS } from '@/service/Share/shared/workEvidence'
import { ITEM_EXTERNAL_SOURCE_VALUES } from '@/schema/share/ShareItem'
import type { ItemEvidence, ItemExternalSource, ItemKind, ItemMatchStatus } from '@/schema/share/ShareItem'

/** 条目类型九枚举（白名单口径，对齐 ShareFilm.FilmMediaType；来源 schema/ShareItem.ts 注释） */
export const ITEM_KINDS = ['movie', 'tv', 'game', 'book', 'comic', 'software', 'course', 'music', 'other'] as const

/** 刮削/校验状态枚举 */
export const ITEM_MATCH_STATUSES = ['pending', 'matched', 'verified', 'notFound'] as const

/** 外部元数据来源枚举（含 custom/none；2026-10-09 起派生自 ShareItem 真源——手工清单曾漏 youku） */
export const ITEM_EXTERNAL_SOURCES = [...ITEM_EXTERNAL_SOURCE_VALUES, 'custom', 'none'] as const

/** 枚举白名单校验（query/body 人工入参的第一道闸；注意 '' / 非字符串一律 false） */
export function isItemKind(v: unknown): v is ItemKind {
  return typeof v === 'string' && (ITEM_KINDS as readonly string[]).includes(v)
}

export function isItemMatchStatus(v: unknown): v is ItemMatchStatus {
  return typeof v === 'string' && (ITEM_MATCH_STATUSES as readonly string[]).includes(v)
}

export function isItemExternalSource(v: unknown): v is ItemExternalSource {
  return typeof v === 'string' && (ITEM_EXTERNAL_SOURCES as readonly string[]).includes(v)
}

/** 影响 groupKey 的字段（编辑动到这几个才需要重键查重；overview/posterPath 等不动键） */
export const REKEY_FIELDS = ['title', 'kind', 'seasonNumber', 'externalSource', 'externalId'] as const

export type AdminRekeyPatch = Partial<Pick<Record<string, unknown>, (typeof REKEY_FIELDS)[number]>>

/** 重键计算入参（= 决定 groupKey 的五个字段的当前行值） */
export interface AdminRekeyCurrent {
  title: string
  kind: string
  seasonNumber: number
  externalSource: string
  externalId: string
}

/**
 * 管理端编辑重键计算（纯函数）：合并 patch 后用 itemGroupKey 重算归并键，并做冲突判定。
 *
 * 冲突语义：新键 ≠ 本行旧键 且 新键已挂在其他行上（otherGroupKeys 由调用方排除自身）→ conflict，
 * 管理端应引导改用合并接口而不是硬改键。新键 = 旧键时不算冲突（原地改元数据）。
 * 标题经 normalizeItemTitle 归一（NBSP/U+3000 等特殊空格），避免不可见字符造出两条同义 t: 键。
 */
export function resolveAdminRekey(
  current: AdminRekeyCurrent,
  patch: AdminRekeyPatch,
  currentGroupKey: string,
  otherGroupKeys: ReadonlySet<string>
): { groupKey: string; changed: boolean; conflict: boolean } {
  const merged = {
    title: normalizeItemTitle(current.title).slice(0, 200),
    kind: current.kind,
    seasonNumber: current.seasonNumber,
    externalSource: current.externalSource,
    externalId: current.externalId,
    ...(patch as Partial<AdminRekeyCurrent>)
  }
  const groupKey = itemGroupKey(merged)
  const changed = groupKey !== currentGroupKey
  return { groupKey, changed, conflict: changed && otherGroupKeys.has(groupKey) }
}

/** 证据路径并集（保序去重；空串/纯空白丢弃；封顶 MAX_EVIDENCE_PATHS） */
export function mergeEvidencePaths(existing: unknown, incoming: string[] | null | undefined): string[] | null {
  const set: string[] = []
  for (const p of [...(((existing as ItemEvidence | null)?.paths as string[]) ?? []), ...(incoming ?? [])]) {
    const v = String(p ?? '').trim()
    if (v && !set.includes(v)) set.push(v)
    if (set.length >= MAX_EVIDENCE_PATHS) break
  }
  return set.length ? set : null
}

/**
 * 合并边 evidence（纯函数；ItemService upsertEdge / adoptTitleAliasItems / 管理端合并共用）：
 * paths 并集（保序去重封顶 20）；sizeHint 取新优先、新无则保留旧（旧 sizeHint 有值且新无 → 保留旧）；
 * manual 手动边标记有一方即为 true。paths/sizeHint 全空且无 manual 标记才返回 null。
 */
export function mergeEdgeEvidence(existing: ItemEvidence | null, incoming: ItemEvidence | null): ItemEvidence | null {
  const paths = mergeEvidencePaths(existing, incoming?.paths ?? null)
  const sizeHint = incoming?.sizeHint ?? existing?.sizeHint
  const manual = incoming?.manual === true || existing?.manual === true
  if (!paths && !sizeHint && !manual) return null
  return {
    paths: paths ?? [],
    ...(sizeHint ? { sizeHint } : {}),
    ...(manual ? { manual: true } : {})
  }
}
