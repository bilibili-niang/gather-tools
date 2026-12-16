/**
 * 富化 work 归一到资源主绑定条目（e: 键）的判定纯函数（2026-12-07 作品重复卡根治）。
 *
 * 背景：一个资源同时挂 e: 镜像边（tmdbMeta 主绑定）与 t: 证据边（works 富化），
 * 当 work 标题与主绑定同作（如「诡秘之主 第1季」vs「诡秘之主」）时会裂成两张作品卡，
 * 同一批资源被双卡重复计数——手动重绑后「源卡空、目标卡不涨」即由此而来。
 * 本函数让写边阶段就把同作 work 直接挂到主绑定 e: 条目，从源头断根。
 *
 * 依赖 cleanTitle（ItemAutoMatchService 下的独立纯函数文件），不反向 import 任何 service，无循环依赖。
 */
import { cleanTitle } from '@/service/Share/ItemAutoMatchService/cleanTitle'

/** 作品身份比对用的强归一：剥季词/技术词/扩展名/季集标记 + 去标点空白 */
export function identityKey(title: string): string {
  const c = cleanTitle(title)
  // cleanTitle 剥「S1」「第1季」但不剥连写季集标记 S01E01 / S1E2，补一刀防同作漏归一
  const noEpisode = c.main.replace(/\bS\d{1,2}\s*E\d{1,3}\b/gi, ' ')
  const squash = (s: string) => String(s ?? '').toLowerCase().replace(/[\s:：,，.。!！?？'’"“”\-_～~｜|·()（）【】\[\]]/g, '')
  return squash(noEpisode) || squash(title)
}

export interface AdoptableWork {
  title: string
  mediaType?: string | null
}

export interface PrimaryBinding {
  itemId: string
  title: string
  kind: string
}

/**
 * work 是否应归一到主绑定条目。条件全满足才归一（保守，避免合集/多作品资源误并）：
 * 1. 主绑定条目存在且有标题；
 * 2. work 无自身正外部 ID（否则它本就该落自己的 e: 键）；
 * 3. work 与主绑定标题强归一后相等或互含（互含需短侧 ≥2 字符，防单字误命中）；
 * 4. kind 一致（movie/tv/... 不同不并）。
 */
export function shouldAdoptByPrimary(
  work: AdoptableWork,
  primary: PrimaryBinding,
  workExternalId: string
): boolean {
  if (!primary.itemId || !primary.title) return false
  if (workExternalId) return false
  if (String(work.mediaType ?? 'other') !== primary.kind) return false
  const a = identityKey(work.title)
  const b = identityKey(primary.title)
  if (!a || !b) return false
  if (a === b) return true
  const short = Math.min(a.length, b.length)
  if (short < 2) return false
  return a.includes(b) || b.includes(a)
}

/** 占位 meta 判定（2026-12-09 首页短剧双卡根治）：富化失败写入的占位 meta
 *  `{tmdbId:0,notFound:true,title:原始脏标题}` 不可作为正式作品身份。
 *  与 displayTitleOf 的占位判据同源（tmdbId<=0 或 notFound=true）。 */
export function isPlaceholderMeta(meta: { tmdbId?: unknown; notFound?: unknown } | null | undefined): boolean {
  if (!meta) return true
  if (meta.notFound === true) return true
  const id = Number(meta.tmdbId)
  return !Number.isFinite(id) || id <= 0
}

/**
 * 占位主绑定是否应让位给 works 干净条目（2026-12-09 首页短剧双卡根治，纯函数）。
 *
 * 背景：占位 meta 建 t:脏标题 主绑定卡 + works 建 t:干净剧名 证据卡 → 首页双卡。
 * 实测 3488/3488 双卡 share 都有 works 边，故"占位 + 同作 works 唯一命中"时删脏主绑定边零误伤。
 * 保守条件（全满足才返回）：
 *   1. primaryItemId 非空 且 meta 为占位（真 TMDB 命中不动）；
 *   2. works 中恰有 1 条无自身正外部 ID、有真实 title 的候选（合集/多候选不动）；
 *   3. 该候选标题与 meta 标题强归一后相等或互含（短侧 ≥2 字）。
 * 命中返回待删的脏主绑定 itemId；否则 null。
 */
export function findPlaceholderPrimaryToDrop(
  meta: { tmdbId?: unknown; notFound?: unknown; title?: unknown } | null | undefined,
  works: Array<{ title?: string; tmdbId?: unknown; mediaType?: string | null }> | null | undefined,
  primaryItemId: string | null
): string | null {
  if (!primaryItemId || !isPlaceholderMeta(meta)) return null
  const metaTitle = String(meta?.title ?? '')
  const metaKey = identityKey(metaTitle)
  if (!metaTitle || !metaKey) return null
  const candidates = (works ?? []).filter((w) => {
    if (!w?.title) return false
    const ownId = Number(w.tmdbId)
    if (Number.isFinite(ownId) && ownId > 0) return false // 有自身正 ID 的作品本就该独立成卡
    const wk = identityKey(String(w.title))
    if (!wk) return false
    if (wk === metaKey) return true
    const short = Math.min(wk.length, metaKey.length)
    return short >= 2 && (wk.includes(metaKey) || metaKey.includes(wk))
  })
  if (candidates.length !== 1) return null // 无候选或多候选（合集）一律不动
  return primaryItemId
}
