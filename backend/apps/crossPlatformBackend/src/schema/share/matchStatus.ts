/**
 * 刮削匹配状态的唯一判定口径（2026-12-09 语义修复）
 *
 * 背景：旧口径 `metaMatchStatusOf(meta)` 只看 share.tmdbMeta.notFound，导致
 * 「条目层已匹配到图书/影视、主绑定仍是 notFound 占位」的资源显示为查无——同一行
 * 同时断言「是一本《X》」和「什么都没识别出来」，语义互斥。
 *
 * 新口径：**状态 = 该资源整体识别结论，取最高等级证据**
 *   存在任一已匹配的外部条目（e: 条目） → matched（条目层的识别结果同样是身份证据）
 *   无外部条目 + 无主绑定            → unmatched（从未刮削）
 *   无外部条目 + 主绑定 notFound      → not_found（真的全源查无）
 *   无外部条目 + 主绑定命中           → matched
 *
 * 纯函数模块：零 DB / 零 Sequelize 依赖（沿用 bookTitle 的先例），
 * 便于单测与存量回填脚本直接复用，避免口径在每个写点各写一份。
 */

/** 刮削匹配状态（与 share.metaMatchStatus 列同域，三态不变——不扩散枚举以免污染筛选/统计） */
export type MetaMatchStatus = 'unmatched' | 'matched' | 'not_found'

/** 主绑定 notFound 判定所需的最小结构（TmdbMetaColumn 的子集） */
export interface MetaNotFoundLike {
  notFound?: boolean | null
}

/** 条目外部匹配判定所需的最小结构（share_item 的子集） */
export interface ItemIdentityLike {
  /** none = 无外部来源的标题键条目（t: 键） */
  externalSource?: string | null
  externalId?: string | number | null
  /** pending / matched / verified / notFound */
  matchStatus?: string | null
}

/** 视为「已识别」的条目状态：matched=接口命中、verified=已有信息经校验复用 */
const MATCHED_ITEM_STATUS = new Set(['matched', 'verified'])

/**
 * 条目是否携带可采信的外部身份。
 * 只有 e: 条目（externalSource 非空且非 none + externalId 非空 + 状态 matched/verified）才算证据；
 * 纯标题键 t: 条目只是形态归类，不是识别结果——这是旧口径最大的语义漏洞。
 */
export function isExternalItemMatched(item?: ItemIdentityLike | null): boolean {
  if (!item) return false
  const source = String(item.externalSource ?? '').trim()
  if (!source || source === 'none') return false
  const id = String(item.externalId ?? '').trim()
  if (!id || id === '0') return false
  return MATCHED_ITEM_STATUS.has(String(item.matchStatus ?? '').trim())
}

/** 条目集合里是否存在已识别的外部条目 */
export function hasExternalMatchedItem(items?: readonly (ItemIdentityLike | null | undefined)[] | null): boolean {
  if (!items || items.length === 0) return false
  for (const item of items) if (isExternalItemMatched(item)) return true
  return false
}

/** 从条目集合里取第一条已识别的外部条目（写回主绑定用；调用方保证非空） */
export function pickMatchedExternalItem<T extends ItemIdentityLike>(items?: readonly (T | null | undefined)[] | null): T | null {
  if (!items) return null
  for (const item of items) if (item && isExternalItemMatched(item)) return item
  return null
}

/** 回写候选需要的最小结构：身份 + 置信度 + 标题（share_item 的子集） */
export interface ItemEvidenceLike extends ItemIdentityLike {
  title?: string | null
  matchConfidence?: number | string | null
}

/**
 * 标题归一：去空白/标点/符号/**数字**、拉丁转小写，只留字母与汉字。
 * 数字必须去掉——`001.mp4` 与 `001锂X` 共享 "001"、`1080p` 与 `Глубина 1080` 共享 "1080"，
 * 这类重叠不是标题证据（2026-12-09 评估里正是它把垃圾条目放过闸门）。
 */
export function normalizeTitleForAlign(raw?: string | null): string {
  return String(raw ?? '')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}0-9]/gu, '')
    .slice(0, 64)
}

/** 最长公共子串长度（归一后比对；标题短、限长 64，O(n·m) 可接受） */
function longestCommonSubstring(a: string, b: string): number {
  if (!a || !b) return 0
  let best = 0
  const prev = new Array(b.length + 1).fill(0)
  for (let i = 1; i <= a.length; i += 1) {
    let diag = 0
    for (let j = 1; j <= b.length; j += 1) {
      const saved = prev[j]
      if (a[i - 1] === b[j - 1]) {
        prev[j] = diag + 1
        if (prev[j] > best) best = prev[j]
      } else {
        prev[j] = 0
      }
      diag = saved
    }
  }
  return best
}

/**
 * 条目标题与资源标题是否「足够对齐」——回写主绑定前的质量闸门。
 * 原因（2026-12-09 生产实测）：一个 102 集短剧的条目里混着 `Nooma Open 019`、`016`、`#005`
 * 这类低质自动匹配，谁排前面谁就把垃圾标题写进主绑定。对齐阈值取 3 个连续字符，
 * 对中文（3 字起）和英文（3 字母起）都够用，又不会把完全不相干的标题放过。
 */
export function titlesAlign(shareTitle?: string | null, itemTitle?: string | null): boolean {
  const a = normalizeTitleForAlign(shareTitle)
  const b = normalizeTitleForAlign(itemTitle)
  if (!a || !b) return false
  if (a.includes(b) || b.includes(a)) return b.length >= 2
  return longestCommonSubstring(a, b) >= 3
}

/**
 * 条目标题是否与文件树里的某个文件名对上——第二信号。
 * 场景：资源标题本身是脏的（`2026年11月21日`、`面战争三国 v1+7DLC` 这类抓取噪声），
 * 但网盘目录里的文件名往往还留着真名（`铁丨血丨女丨枪丨手 4K(2024).mp4`）。
 */
export function alignsWithFileNames(itemTitle?: string | null, fileNames?: readonly string[] | null): boolean {
  if (!itemTitle || !fileNames || !fileNames.length) return false
  for (const name of fileNames) {
    if (titlesAlign(name, itemTitle)) return true
  }
  return false
}

/**
 * 文件名信号的**强度**判定：光「命中一个文件」不够，要看命中占整包比例。
 * 单文件/小包（≤6 个文件）命中 1 个就说明这包就是这个作品；
 * 大包（合集、资源站打包）必须命中 ≥2 个且过半，否则那只是包里夹带的一部。
 */
export function fileNameEvidenceStrong(itemTitle?: string | null, fileNames?: readonly string[] | null): boolean {
  if (!itemTitle || !fileNames || !fileNames.length) return false
  const hit = fileNames.filter(name => titlesAlign(name, itemTitle)).length
  if (!hit) return false
  const ratio = hit / fileNames.length
  if (fileNames.length <= 6) return ratio >= 0.5
  return hit >= 2 && ratio >= 0.5
}

/** 归一后是否还有实际内容（排除 `001`、`#005`、`016` 这类纯序号） */
export function hasMeaningfulTitle(raw?: string | null): boolean {
  return normalizeTitleForAlign(raw).length >= 2
}

export interface EvidencePickContext {
  /** 资源标题（可能为脏：日期/序号） */
  shareTitle?: string | null
  /** 文件树里的文件名样例（第二信号来源） */
  fileNames?: readonly string[] | null
  /** 唯一证据兜底：仅一条外部证据 + 高置信 + 标题有内容时采信（跨语言标题的唯一出路） */
  allowSoleEvidence?: boolean
  /** 唯一证据兜底的最低置信度（默认 0.75） */
  soleEvidenceMinConfidence?: number
}

/**
 * 回写主绑定用的证据优选（比 pickMatchedExternalItem 严格）：
 * 采信条件（任一）：条目标题与资源标题对齐 / 与文件名对齐 / 唯一证据且高置信兜底。
 * 都不满足返回 null —— 调用方只改状态、不动 tmdbMeta（宁可留空，不把错标题固化）。
 * 排序 = verified 优先 → 置信度高 → 证据强度（资源标题 > 文件名 > 单独置信）。
 * 与 pickMatchedExternalItem 分开是刻意的：**状态判定要宽松**（有证据就是 matched），
 * **主绑定回写要保守**（写错一次就长期污染展示与作品聚合）。
 */
export function pickBestEvidenceItem<T extends ItemEvidenceLike>(
  items?: readonly (T | null | undefined)[] | null,
  ctx?: EvidencePickContext | string | null
): T | null {
  if (!items) return null
  // 兼容旧签名 pickBestEvidenceItem(items, shareTitle)
  const opts: EvidencePickContext = typeof ctx === 'string' || ctx == null ? { shareTitle: ctx as any } : ctx
  const evidence = items.filter((i): i is T => Boolean(i) && isExternalItemMatched(i))
  if (!evidence.length) return null
  // 合集（多条证据）只认资源标题对齐：文件名只是其中一部的名字，拿来当整包作品身份必错
  const isCollection = evidence.length >= 3
  let best: T | null = null
  let bestScore = -1
  for (const item of evidence) {
    let strength = 0
    if (titlesAlign(opts.shareTitle, item.title)) strength = 20
    else if (!isCollection && fileNameEvidenceStrong(item.title, opts.fileNames)) strength = 10
    else continue
    const verified = String(item.matchStatus ?? '').trim() === 'verified' ? 1 : 0
    const conf = Number(item.matchConfidence ?? 0)
    const score = verified * 1000 + (Number.isFinite(conf) ? conf * 100 : 0) + strength
    if (score > bestScore) {
      best = item
      bestScore = score
    }
  }
  return best
}

/**
 * 唯一派生口径：状态由「主绑定 + 条目证据」共同决定，条目证据优先级更高。
 * 参数保持宽松可选，便于各写点在拿不到条目时退化为旧口径（不会抛错、不会误标 unmatched）。
 */
export function resolveMetaMatchStatus(
  meta?: MetaNotFoundLike | null,
  items?: readonly (ItemIdentityLike | null | undefined)[] | null
): MetaMatchStatus {
  if (hasExternalMatchedItem(items)) return 'matched'
  if (!meta) return 'unmatched'
  return meta.notFound ? 'not_found' : 'matched'
}
