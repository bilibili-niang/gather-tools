/**
 * LLM works 作品单元归约（2026-12-07，方案 .docs/12-07/合集拆分与LLM作品单元识别改造方案.md §P0-2）
 *
 * 背景：LLM 审查 prompt 已要求「一个作品=一项」，但模型仍可能把分集文件逐项输出
 * （生产实测「百花杀2026」20 条 `01- 高码率`，「九门2026」同类），或把低置信噪声当作品。
 * 本模块在 enrichWorks 之前做确定性归约：纯编号/技术词单元按父目录收敛为单一剧集，
 * 同名同季重复项合并，音频章节改走非影视路由，低置信项进审计不建边。
 *
 * 边界：纯函数、零 IO；清洗/季号/置信门槛全部复用 CodeReview 既有实现（AGENTS.md §15 单一真源）。
 */
import type { FileTreeNode } from '@/schema/share/Share'
import { cleanSearchQuery } from '@/service/Share/ItemAutoMatchService/cleanTitle'
import {
  deinterfereTitle,
  matchSeasonMarker,
  stripNoise,
  WORK_CONFIDENCE,
  type RawWork
} from '@/service/Share/CodeReview/works'
import { WORK_ADMISSION_THRESHOLD, type RejectedWorkItem } from '@/service/Share/CodeReview'
import type { TreeContentKind } from './treeKind'
import { workEvidencePaths } from '@/service/Share/shared/workEvidence'
import type { TreeShapeSignals } from './treeShape'

/** 带多路证据路径的工作单元（旧链路只有单条 evidence 时由共享函数兜底） */
export type NormalizedWork = RawWork & { evidencePaths: string[] }

export interface NormalizedWorksResult {
  works: NormalizedWork[]
  /** 被归约/改路由的单元（保留原证据，供 aiReviewResult 审计） */
  mergedWorks: RejectedWorkItem[]
  /** 低信号/超限被拒的单元（不建边、不富化） */
  rejectedWorks: RejectedWorkItem[]
}

/** 纯技术词（清洗后无任何作品信号） */
const TECHNICAL_ONLY = /^(?:4k|hdr|hdr10|web|webdl|web-dl|uhd|2160p|1080p|720p|x265|h264|remux|rip|ldrip|bluray|aac|ddp?\d*|高码率|中文字幕|字幕|国语|双语|完整版|收藏版|build(?:\d+)?)$/i
/** 纯序号/集号/部号 */
const CODE_ONLY = /^(?:s?\d{1,4}(?:e\d{1,3})?|第\d{1,4}(?:集|话|期|部))$/i
/** 音频扩展名（章节音频不得走影视 TMDB） */
const AUDIO_EXT = /\.(?:wma|mp3|m4a|flac|aac|wav|ape|ogg)$/i
/** 防爆上限：超出进审计，不静默丢弃 */
const MAX_WORKS = 200

const audit = (w: RawWork, reason: string): RejectedWorkItem => ({
  workTitle: w.title,
  kind: w.kind,
  confidence: w.confidence,
  evidence: w.evidence || null,
  rejectReasons: [reason]
})

function splitPath(p: string): { parent: string; leaf: string } {
  const parts = String(p ?? '').split(/[\\/]/).filter(Boolean)
  return { parent: parts.slice(0, -1).join('/'), leaf: parts[parts.length - 1] ?? '' }
}

function hasTitleSignal(s: string): boolean {
  return /[\u4e00-\u9fff]{2}/u.test(s) || /[A-Za-z]{3,}/u.test(s)
}

/**
 * 从证据父路径由近及远挑出第一个「有作品信号」的祖先目录名作为剧名。
 *
 * 背景（2026-12-07 只读回放发现）：原实现只取直接父级，遇到 `Season 2`/`S01`/`4K`
 * 这类无信息季目录时会污染剧名（「火凤辽源 第二季」→「Season 2」），或直接 fallback
 * 到本身即噪声的 shareTitle（「10- 高码率」）。网盘路径常见形态是
 * `剧名/剧名/S01/4K/S01E01.mp4`，真实剧名在更上层，故改为就近上溯。
 *
 * 跳过规则复用本模块的 TECHNICAL_ONLY/CODE_ONLY 与 hasTitleSignal（单一真源）：
 * 纯技术词、纯序号/集号、`Season N`、无信号段一律跳过；全无信号则返回空串由调用方拒绝。
 */
export function pickShowNameFromPath(parent: string, shareTitle: string): string {
  const segments = String(parent ?? '').split(/[\\/]/).filter(Boolean).reverse()
  for (const seg of segments) {
    const cleaned = stripNoise(deinterfereTitle(seg)).trim()
    if (!cleaned) continue
    const noSeason = cleaned.replace(/第\s*[0-9一二三四五六七八九十两]+\s*季/gi, '').trim()
    const candidate = noSeason || cleaned
    if (TECHNICAL_ONLY.test(candidate) || CODE_ONLY.test(candidate.replace(/[\s._\-—:：]/g, ''))) continue
    if (/^season\s*\d+$/i.test(candidate)) continue
    if (!hasTitleSignal(candidate)) continue
    return candidate
  }
  // 父路径无有效祖先时回退分享标题；若标题本身是纯序号/技术词，返回空串让调用方拒绝
  const fallback = String(shareTitle ?? '').trim()
  if (isCodeLikeWorkTitle(fallback)) return ''
  return fallback
}

/**
 * 判断单元标题是否「无作品信号」：纯数字、纯集号、纯技术词、或清洗后无文字。
 * 例：`01- 高码率`、cleanSearchQuery→`高码率` → codeLike；`第6部：万罚朝中` → 非 codeLike。
 */
export function isCodeLikeWorkTitle(title: string): boolean {
  const cleaned = deinterfereTitle(stripNoise(title)).trim()
  const query = cleanSearchQuery(title).trim()
  const bare = cleaned.replace(/[\s._\-—:：]/g, '')
  if (!bare || CODE_ONLY.test(bare)) return true
  if (TECHNICAL_ONLY.test(cleaned)) return true
  if (!hasTitleSignal(cleaned)) return true
  // cleanSearchQuery 已剥掉序号/画质词，只剩技术词时同样视为无信号（如「01- 高码率」→「高码率」）
  if (TECHNICAL_ONLY.test(query)) return true
  return false
}

/**
 * 作品单元归约。输入是 parseReviewOutput 的 works（RawWork 形态），输出只含可信作品。
 */
export function normalizeLlmWorks(input: {
  works: RawWork[]
  shareTitle: string
  tree?: FileTreeNode | null
  treeKind?: TreeContentKind
  /** P2 结构信号：有声书树强制非影视路由 */
  shape?: TreeShapeSignals
}): NormalizedWorksResult {
  const mergedWorks: RejectedWorkItem[] = []
  const rejectedWorks: RejectedWorkItem[] = []
  const shareTitle = String(input.shareTitle ?? '')

  const toWork = (w: any): NormalizedWork => ({
    title: String(w?.title ?? ''),
    kind: String(w?.kind ?? 'other'),
    confidence: Number.isFinite(Number(w?.confidence)) ? Number(w.confidence) : 0,
    seasonNumber: Number(w?.seasonNumber) > 0 ? Math.floor(Number(w.seasonNumber)) : null,
    seasons: w?.seasons != null ? String(w.seasons) : null,
    episodes: Number(w?.episodes) >= 1 ? Math.floor(Number(w.episodes)) : null,
    evidence: w?.evidence != null ? String(w.evidence) : '',
    evidencePaths: workEvidencePaths(w),
    sizeHint: w?.sizeHint != null ? String(w.sizeHint) : null
  })

  const raw = (input.works ?? []).map(toWork).filter((w) => Boolean(w.title.trim()))
  const kept: NormalizedWork[] = []
  /** 纯编号组：按父路径聚合，父目录名即剧名 */
  const codeGroups = new Map<string, { parentName: string; items: NormalizedWork[] }>()

  for (const w of raw) {
    if (isCodeLikeWorkTitle(w.title)) {
      const { parent } = splitPath(w.evidence)
      const key = parent || `__root__${shareTitle}`
      const parentName = pickShowNameFromPath(parent, shareTitle)
      const g = codeGroups.get(key) ?? { parentName, items: [] }
      g.items.push(w)
      codeGroups.set(key, g)
      continue
    }
    kept.push(w)
  }

  // 1. 纯编号组 → 单一剧集单元；同组多条只保留一项，其余进审计
  for (const g of codeGroups.values()) {
    const items = g.items
    if (items.length === 1) {
      rejectedWorks.push(audit(items[0], '无作品信号（纯序号/技术词）且无同父目录兄弟单元可归并'))
      continue
    }
    const showName = g.parentName
    if (!showName || isCodeLikeWorkTitle(showName)) {
      items.forEach((w) => rejectedWorks.push(audit(w, '纯序号单元的父目录/分享标题均无作品信号，拒绝产出噪声剧名')))
      continue
    }
    const seasonNumber = items.find((w) => w.seasonNumber != null)?.seasonNumber
      ?? matchSeasonMarker(g.parentName)
      ?? 0
    // 父目录名如「第2季」时剥季号，避免剧名带季尾缀
    const title = String(showName).replace(/第\s*[0-9一二三四五六七八九十两]+\s*季/gi, '').trim() || showName
    const episodeCount = items.reduce((n, w) => n + (w.episodes ?? 0), 0) || items.length
    const first = items[0]
    kept.push({
      title,
      kind: 'tv',
      confidence: Math.max(WORK_CONFIDENCE.structural, ...items.map((w) => w.confidence)),
      seasonNumber: seasonNumber || null,
      seasons: seasonNumber ? `S${String(seasonNumber).padStart(2, '0')}` : null,
      episodes: episodeCount,
      evidence: first.evidence,
      evidencePaths: workEvidencePaths({ evidencePaths: items.flatMap((w) => w.evidencePaths) }),
      sizeHint: first.sizeHint
    })
    for (const w of items.slice(1)) mergedWorks.push(audit(w, `连续编号单元归并到剧集「${title}」`))
  }

  // 2. 同名同季重复项合并（不同片名合集互不合并）
  const dedup = new Map<string, NormalizedWork>()
  for (const w of kept) {
    const key = `${w.kind}|${w.title.toLowerCase()}|${w.seasonNumber ?? 0}`
    const prev = dedup.get(key)
    if (!prev) {
      dedup.set(key, w)
      continue
    }
    prev.episodes = Math.max(prev.episodes ?? 0, w.episodes ?? 0) || null
    prev.confidence = Math.max(prev.confidence, w.confidence)
    prev.evidencePaths = workEvidencePaths({ evidencePaths: [...prev.evidencePaths, ...w.evidencePaths] })
    mergedWorks.push(audit(w, `同名同季单元归并到「${prev.title}」`))
  }

  // 3. 音频章节改路由 + 准入门槛 + 防爆上限
  const out: NormalizedWork[] = []
  for (const w of dedup.values()) {
    if ((input.shape?.nonFilm || AUDIO_EXT.test(w.evidence)) && (w.kind === 'movie' || w.kind === 'tv')) {
      mergedWorks.push(audit(w, input.shape?.nonFilm
        ? '文件树为有声书/章节音频，改走 music 路由，禁止 TMDB 影视匹配'
        : '证据路径为音频章节，改走 music 路由，禁止 TMDB 影视匹配'))
      w.kind = 'music'
      w.seasonNumber = null
      w.seasons = null
    }
    if (w.confidence < WORK_ADMISSION_THRESHOLD) {
      rejectedWorks.push(audit(w, `confidence ${w.confidence} < ${WORK_ADMISSION_THRESHOLD}`))
      continue
    }
    if (out.length >= MAX_WORKS) {
      rejectedWorks.push(audit(w, `作品单元数超过上限 ${MAX_WORKS}`))
      continue
    }
    out.push(w)
  }

  return { works: out, mergedWorks, rejectedWorks }
}
