/**
 * 代码审查服务 - 纯规则审查引擎（无 LLM / 无网络 / 结果可复现）
 *
 * 来源：.docs/09-15/AI审查代码化与多作品展示需求.md
 * 对标 AiReviewService 的 LLM 审查（形态/匹配/违法），输出同契约 JSON：
 *   { kind, match, legal, 各项 confidence/evidence, engine:'code', rules[] }
 * 状态机与阈值复用 AiReviewService.mapStatus（违法 0.85 / unbound 0.85）。
 * （2026-09-29 分类体系退役：category/categoryConfidence/categoryEvidence 字段与
 *  shareCategory 枚举注入移除，分类维度由标签体系承担。）
 *
 * P5-8.8：works / worksCount 字段下线，作品清单改读 share_film_map（CodeReviewRunner
 * 末尾 attachShareFilms 挂 film/map 边）。本地 works 局部变量仍保留供 match/kind 内部计算。
 *
 * 旧 works 语义（已下线）：works 是资源内容清单——一个网盘资源下可含
 * 多部作品（多部电影/多个软件）或多季多集（S01~S05 各一项），是展示聚合的一等数据源；
 * tmdbMeta 是主作品绑定（展示富化/去重/匹配基线），审查永不写它。
 */
import type { FileTreeNode } from '@/schema/share/Share'
import { cleanName, dice, segments } from '@/service/PanCrawl/search/titleMatcher'
import { analyzeTree, extractWorks, judgeDroppable, type RawWork } from './works'
import { judgeLegal, collectTreeNames } from './legal'
import { judgeKind } from './kind'

/** works 准入门槛（M5-1）：低于该置信度不建 film/map 边，只落 rejectedWorks 供人工复核 */
export const WORK_ADMISSION_THRESHOLD = 0.7

/** rejectedWorks/droppedWorks 审计条目（aiReviewResult JSON 字段，M5-1/M5-4） */
export interface RejectedWorkItem {
  workTitle: string
  kind: string
  confidence: number
  evidence: string | null
  rejectReasons: string[]
}

export interface CodeReviewInput {
  /** 分享标题 */
  title: string
  /** 网盘平台 */
  platform: string
  /** tmdbMeta 摘要（match 校验基线；无绑定为 null）；tmdbId<=0/notFound=true 为占位，match 豁免 */
  tmdbMeta: { title: string; originalTitle: string | null; mediaType: string; year: number | null; tmdbId?: unknown; notFound?: unknown } | null
  /** 文件树根节点（无树传 null） */
  tree: FileTreeNode | null
}

export interface CodeReviewResult extends Record<string, unknown> {
  engine: 'code'
  kind: string
  match: 'match' | 'mismatch' | 'uncertain' | 'not_applicable'
  matchConfidence: number
  matchEvidence: string[]
  suggestedTitle: string | null
  legal: 'legal' | 'illegal' | 'suspicious'
  legalConfidence: number
  legalCategory: string | null
  legalEvidence: string[]
  keywords: { actors: string[]; tags: string[] }
  rules: string[]
  /**
   * works 运输字段（P5-8.8 回归修复 + M5 恢复）：review 产出 → enrichWorks 富化 → attachShareFilms 挂边。
   * **调用方写 aiReviewResult 前必须剥离**（P5-8.8 works JSON 下线约定，runner/批量路径各自 delete）。
   * P5-8.8 曾把本字段从返回值删除，导致 0917 起 enrich/attach 收到空数组、新资源 works 边断供。
   */
  works?: RawWork[]
  worksCount?: number
}

/** 汉字字符重叠率（译名变体桥接：布里奇顿/布里杰顿家族、潘神/潘神的迷宫） */
function hanOverlap(a: string, b: string): number {
  const han = (s: string) => new Set((s.match(/\p{Script=Han}/gu) ?? []))
  const A = han(a)
  const B = han(b)
  if (A.size === 0 || B.size === 0) return 0
  let inter = 0
  for (const ch of A) if (B.has(ch)) inter++
  return inter / Math.min(A.size, B.size)
}

/** works 名 × tmdbMeta 名 归一化比对（与爬取管线 titleMatcher 同一套清洗/相似度） */
function checkMatch(
  works: RawWork[],
  tmdbMeta: CodeReviewInput['tmdbMeta'],
  treeEntryCount: number,
  lowSignalTree: boolean
): { match: CodeReviewResult['match']; matchConfidence: number; matchEvidence: string[]; suggestedTitle: string | null; rules: string[] } {
  if (!tmdbMeta || !tmdbMeta.title) {
    return { match: 'not_applicable', matchConfidence: 0, matchEvidence: [], suggestedTitle: null, rules: ['match:no-meta'] }
  }
  // 占位 meta（富化失败：tmdbId<=0 或 notFound=true）不是真实作品绑定——如采集日期「2026年11月20日」。
  // 拿它和文件树作品名比对必然 mismatch，会把「没绑定」误判成「绑错了」，故直接豁免（2026-12-09）。
  const metaId = Number(tmdbMeta.tmdbId)
  if (tmdbMeta.notFound === true || !Number.isFinite(metaId) || metaId <= 0) {
    return {
      match: 'not_applicable', matchConfidence: 0,
      matchEvidence: ['tmdbMeta 为占位（富化失败），无有效作品绑定可供匹配校验'],
      suggestedTitle: null, rules: ['match:placeholder-meta']
    }
  }
  const metaNames = [tmdbMeta.title, tmdbMeta.originalTitle].filter((t): t is string => !!t && t.trim().length > 0).map((t) => cleanName(t))
  if (metaNames.length === 0) {
    return { match: 'not_applicable', matchConfidence: 0, matchEvidence: [], suggestedTitle: null, rules: ['match:meta-blank'] }
  }

  let bestSim = 0
  let bestWork: RawWork | null = null
  let exact = false
  for (const w of works) {
    const cleaned = cleanName(w.title)
    // 全串 + 分段（首段/最长汉字段）都参与比对：垃圾尾缀（压制组/规格词）不再拖累整体相似度
    const cands = [...new Set([cleaned, ...segments(cleaned)])].filter((s) => s.length >= 2)
    for (const cand of cands) {
      for (const metaName of metaNames) {
        if (cand === metaName) exact = true
        let sim = cand === metaName ? 1 : dice(cand, metaName)
        // 译名变体桥接：dice 打不到但汉字高度重叠（≥0.6 且 ≥2 字）→ 视作相似
        if (sim < 0.75) {
          const ov = hanOverlap(cand, metaName)
          if (ov >= 0.6 && (cand.match(/\p{Script=Han}/gu)?.length ?? 0) >= 2) sim = Math.max(sim, 0.78)
        }
        if (sim > bestSim) {
          bestSim = sim
          bestWork = w
        }
      }
    }
  }

  // 标题精确同名 → match（文件名本身即强证据，小树/单压缩包也成立，与 AI 语义一致）
  if (exact) {
    return {
      match: 'match',
      matchConfidence: 0.95,
      matchEvidence: [`作品「${bestWork!.title}」与绑定《${tmdbMeta.title}》一致`],
      suggestedTitle: null,
      rules: ['match:title-equal']
    }
  }
  // 树过小且无精确信号 → uncertain（信息不足，与 AI 的 uncertain 语义一致）
  if (treeEntryCount < 3 && works.length <= 1) {
    return { match: 'uncertain', matchConfidence: 0.3, matchEvidence: ['文件树过小，无信息可判'], suggestedTitle: null, rules: ['match:tiny-tree'] }
  }
  // 根名纯数字/无文字信号（如网盘分享 id 命名）→ 无法从内容佐证，交 uncertain 不硬判 mismatch
  if (lowSignalTree && bestSim < 0.75) {
    return { match: 'uncertain', matchConfidence: 0.3, matchEvidence: ['文件名无文字信号，无法佐证匹配'], suggestedTitle: null, rules: ['match:low-signal'] }
  }
  if (bestSim >= 0.75) {
    return {
      match: 'match',
      matchConfidence: Math.min(0.9, 0.6 + bestSim * 0.3),
      matchEvidence: [`作品「${bestWork!.title}」与《${tmdbMeta.title}》相似度 ${bestSim.toFixed(2)}`],
      suggestedTitle: null,
      rules: ['match:title-dice']
    }
  }
  if (bestSim >= 0.5) {
    return { match: 'uncertain', matchConfidence: 0.5, matchEvidence: [`最高相似度 ${bestSim.toFixed(2)}（阈值 0.75），存疑`], suggestedTitle: null, rules: ['match:gray-zone'] }
  }
  return {
    match: 'mismatch',
    matchConfidence: Math.min(0.9, 0.62 + (0.75 - bestSim)),
    matchEvidence: works.length > 0 ? [`清单中无《${tmdbMeta.title}》相关作品（实际为「${works[0].title}」等 ${works.length} 项）`] : ['文件树无可识别作品'],
    suggestedTitle: works[0]?.title ?? null,
    rules: ['match:no-overlap']
  }
}

class CodeReviewService {
  /**
   * 执行一次代码审查（纯函数式，不写库）。
   * 无树返回 null——调用方沿用 AiReviewService 的 no_tree 分支语义。
   */
  review(input: CodeReviewInput): CodeReviewResult | null {
    const { tree } = input
    if (!tree) return null

    const stats = analyzeTree(tree)
    const rawWorks = extractWorks(tree, input.title)

    // 全量序列化：match 校验用全量 works（标题即匹配证据，不受建边门槛影响）
    const allWorks: RawWork[] = rawWorks.map((w) => ({
      title: w.title,
      kind: w.kind,
      confidence: w.confidence,
      seasonNumber: w.seasonNumber,
      seasons: w.seasons,
      episodes: w.episodes,
      evidence: w.evidence,
      sizeHint: w.sizeHint
    }))
    // M5-4 资源级准入：纯课程/纯带货/伪标题 works 不建边，整组/单项落 droppedWorks
    const droppable = judgeDroppable(rawWorks, stats, input.title)
    // M5-1 准入门槛：confidence < 0.7 不建边、不富化，落 rejectedWorks（证据保留，供人工抽样）
    const works: RawWork[] = []
    const rejectedWorks: RejectedWorkItem[] = []
    const droppedWorks: RejectedWorkItem[] = []
    rawWorks.forEach((w, i) => {
      const dropReasons = droppable.get(i)
      const base = { workTitle: w.title, kind: w.kind, confidence: w.confidence, evidence: w.evidence || null }
      if (dropReasons?.length) {
        droppedWorks.push({ ...base, rejectReasons: dropReasons })
        return
      }
      if (w.confidence < WORK_ADMISSION_THRESHOLD) {
        rejectedWorks.push({ ...base, rejectReasons: [`confidence ${w.confidence} < ${WORK_ADMISSION_THRESHOLD}`] })
        return
      }
      works.push(allWorks[i])
    })

    const legal = judgeLegal({ title: input.title, treeNames: collectTreeNames(tree) })
    // 低信号树：全部名称（含子目录/文件）均无文字（纯数字网盘 id 命名），作品与匹配均不可识别
    const treeNames = collectTreeNames(tree, 200)
    const lowSignalTree = !treeNames.some((n) => /[\p{Script=Han}A-Za-z]/u.test(n.name))
    const match = checkMatch(allWorks, input.tmdbMeta, stats.fileCount + stats.dirCount, lowSignalTree)

    // works 主形态：tv 优先（带季即 tv），其余取首个非 other
    const dominantWorkKind = allWorks.some((w) => w.kind === 'tv') ? 'tv' : allWorks.find((w) => w.kind !== 'other')?.kind ?? null
    const kindVerdict = judgeKind({
      stats,
      title: input.title,
      rootName: String(tree.name ?? ''),
      dominantWorkKind
    })

    const rules = [
      `tree:${stats.fileCount}f/${stats.dirCount}d`,
      ...kindVerdict.rules,
      ...match.rules,
      ...legal.rules
    ]

    return {
      engine: 'code',
      kind: kindVerdict.kind,
      match: match.match,
      matchConfidence: match.matchConfidence,
      matchEvidence: match.matchEvidence,
      suggestedTitle: match.suggestedTitle,
      legal: legal.legal,
      legalConfidence: legal.legalConfidence,
      legalCategory: legal.legalCategory,
      legalEvidence: legal.legalEvidence,
      keywords: { actors: [], tags: [] },
      // M5-1/M5-4 审计字段（空数组不占位省略）：随 aiReviewResult 落库，works/worksCount 在调用方落库前剥离，这两组保留
      ...(rejectedWorks.length ? { rejectedWorks } : {}),
      ...(droppedWorks.length ? { droppedWorks } : {}),
      rules,
      // works 运输字段：enrichWorks/attachShareFilms 消费，落库前剥离（见接口注释）
      works,
      worksCount: works.length
    }
  }
}

export const codeReviewService = new CodeReviewService()

// 供测试与富化复用的类型/工具再导出
export type { RawWork } from './works'
export { analyzeTree, extractWorks, humanSize, judgeDroppable, WORK_CONFIDENCE } from './works'
export { parseCnNumber, matchSeasonMarker, stripNoise } from './works'
export { judgeLegal } from './legal'
export { judgeKind } from './kind'
