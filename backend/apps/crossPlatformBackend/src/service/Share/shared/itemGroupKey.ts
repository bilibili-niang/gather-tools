/**
 * item 分组键（item 化读路径共用纯函数，.docs/09-22/资源item化模型重构需求实现文档.md §5.1/§7）
 *
 * 首页卡片聚合口径（D1 已拍板剧集按季出卡）：
 * - 有正外部 ID（externalSource 非 none 且 externalId 非空）→ `e:<source>:<kind>:<externalId>:<season>`
 * - 无外部 ID（rule/none 来源）→ `t:<规范标题小写>:<kind>:<season>`（同名同类型同季归并，D2）
 *
 * e: 键纳入 kind（2026-11-27 修复）：TMDB movie/tv 是两套独立 ID 空间（movie/4588=色戒、
 * tv/4588=急诊室的故事），旧格式 e:tmdb:<id>:<season> 把两部作品并成同一条目/作品卡。
 * 所有外部源统一带 kind，一次性堵住同类碰撞（旧表 share_film 唯一键本就含 mediaType）。
 *
 * 键长上限：t: 键标题段截断到 160 字符，保证整键不超 share_item.groupKey 的 191 列宽
 * （e: 键 source≤20+kind≤8+id≤64+season≤11 仍 < 191，不截断）。
 * 纯函数放 shared 供 Repository（计数）与 Service（分组）共用，避免跨层反向 import。
 */

/** 特殊空格归一（网盘文件名常见 NBSP/U+3000 等；与回填脚本/ItemService 同口径） */
export function normalizeItemTitle(s: unknown): string {
  return String(s ?? '')
    .replace(/[\u00a0\u2002-\u200a\u202f\u3000]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export interface ItemGroupKeyInput {
  externalSource?: string | null
  externalId?: string | null
  seasonNumber?: number | null
  title: string
  kind: string
}

export function itemGroupKey(it: ItemGroupKeyInput): string {
  const season = Number(it.seasonNumber) > 0 ? Number(it.seasonNumber) : 0
  const source = String(it.externalSource ?? '')
  const externalId = String(it.externalId ?? '').trim()
  const kind = String(it.kind ?? 'other')
  if (source && source !== 'none' && externalId) return `e:${source}:${kind}:${externalId}:${season}`
  // 标题段截 160：t: 键 = 前缀2 + 标题160 + kind(≤8) + season(≤11) + 3 冒号 ≤ 184 < 191 列宽，防超长标题插入报错
  return `t:${normalizeItemTitle(it.title).toLowerCase().slice(0, 160)}:${String(it.kind ?? 'other')}:${season}`
}

/**
 * 条目组键 → 影片聚合键（去季）：groupKey 末段恒为季号，剥掉即「同部影片全部季」的归并键
 * （e:tmdb:tv:1396:1 → e:tmdb:tv:1396；旧 4 段 e:tmdb:1396:1 → e:tmdb:1396；t:绝命毒师:tv:2 → t:绝命毒师:tv）。
 * 首页一影片一卡用（0924 用户需求：同影片多季条目合并单卡，点进看全部包含资源）。
 * 返回 null 表示键形态不合法（非 e:/t: 键或无季段）。
 */
export function workKeyOfGroupKey(key: string): string | null {
  const k = String(key ?? '')
  if (!k.startsWith('e:') && !k.startsWith('t:')) return null
  const idx = k.lastIndexOf(':')
  return idx > 2 ? k.slice(0, idx) : null
}

/**
 * 解析 groupKey：e: 键新格式 5 段 e:<source>:<kind>:<externalId>:<season>，旧格式 4 段
 * e:<source>:<externalId>:<season>（kind 缺省，迁移期/旧数据）；t: 键 title 可能含冒号，
 * 取末两段为 kind/season。externalId 若含冒号则按中间段拼回。
 */
export function parseItemGroupKey(key: string): { source?: string; externalId?: string; title?: string; kind?: string; season: number } {
  const parts = String(key ?? '').split(':')
  if (parts[0] === 'e' && parts.length >= 4) {
    const season = Number(parts[parts.length - 1]) || 0
    const isNew = parts.length >= 5
    const kind = isNew ? parts[2] : undefined
    const externalId = (isNew ? parts.slice(3, -1) : parts.slice(2, -1)).join(':')
    return { source: parts[1], kind, externalId, season }
  }
  if (parts[0] === 't' && parts.length >= 4) {
    const season = Number(parts[parts.length - 1]) || 0
    const kind = parts[parts.length - 2]
    const title = parts.slice(1, parts.length - 2).join(':')
    return { title, kind, season }
  }
  return { season: 0 }
}
