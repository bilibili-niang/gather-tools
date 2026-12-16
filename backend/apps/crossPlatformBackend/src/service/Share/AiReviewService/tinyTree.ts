/**
 * 小树复检（2026-09-15 用户需求）
 *
 * 背景：部分资源的文件树「总大小 < 10M」大概率是当初探测不完整（树拿到一部分）。
 * 流程：<10M → 重新探测（复用 verifyPanLink + buildFileTreeColumn，与文件树刷新服务同源）
 *       → 新树仍 <10M → AI 判定「是否全部为空文件/无效文件」→ 高置信判定为真 → Share 模型删除（软删）。
 *
 * 本文件只放纯逻辑（判定/渲染/解析/决策），网络与 DB 操作在 index.ts 集成。
 */
import type { FileTreeColumn, FileTreeNode } from '@/schema/share/Share'

/** 「小树」阈值：文件总大小小于该值视为疑似探测不完整 */
export const TINY_TREE_THRESHOLD_BYTES = 10 * 1024 * 1024

/** AI 判定为全空/无效后执行删除的置信度门槛（与违法下架阈值一致） */
export const TH_DELETE_INVALID = 0.85

/**
 * 计算文件树总字节数。
 * 优先用平台直出的 totalSize（number 即采信，含 0——平台说总大小为 0 是「确实没内容」的强信号，
 * 2026-09-15 实测库里存在成批 totalSize=0 单文件空资源）；缺失/null 时从树节点 DFS 累加文件 size；
 * 两者都拿不到返回 known=false（大小未知——不触发重探测，防误判误删）。
 */
export function computeTreeBytes(fileTree: FileTreeColumn | null | undefined): { bytes: number; known: boolean } {
  if (!fileTree) return { bytes: 0, known: false }
  if (typeof fileTree.totalSize === 'number' && fileTree.totalSize >= 0) {
    return { bytes: fileTree.totalSize, known: true }
  }
  let sum = 0
  let seenAny = false
  const walk = (node: FileTreeNode | null | undefined) => {
    if (!node) return
    if (node.type === 'file' && typeof node.size === 'number') {
      sum += node.size
      seenAny = true
    }
    if (Array.isArray(node.children)) node.children.forEach(walk)
  }
  walk(fileTree.tree)
  // 一个文件的 size 都没有：树结构在但大小信息全缺 → 未知
  return seenAny ? { bytes: sum, known: true } : { bytes: 0, known: false }
}

/** 小树判定用树文本（带每文件字节大小；小树体量小，直接全量渲染，上限兜底防爆行） */
export function renderTreeWithSizes(tree: FileTreeNode | null | undefined, maxLines = 400): string {
  if (!tree) return '(无文件树)'
  const lines: string[] = []
  let truncated = false
  const fmtSize = (n: number) => (n === 0 ? '0B(空文件)' : `${(n / 1024 / 1024).toFixed(2)}MB`)
  const walk = (node: FileTreeNode, prefix: string) => {
    if (lines.length >= maxLines) {
      truncated = true
      return
    }
    const label = node.type === 'dir' ? `${node.name}/` : `${node.name}${typeof node.size === 'number' ? ` [${fmtSize(node.size)}]` : ' [大小未知]'}`
    lines.push(prefix + label)
    if (Array.isArray(node.children)) node.children.forEach((c) => walk(c, `${prefix}  `))
  }
  walk(tree, '')
  if (truncated) lines.push('...(文件树过大已截断)')
  return lines.join('\n')
}

/** AI 判定输出结构 */
export interface TinyTreeVerdict {
  /** true = 树中全部是空文件/无效文件（无任何有效内容） */
  allInvalid: boolean
  /** 置信度 0~1 */
  confidence: number
  /** 判定依据（落 aiReviewResult 供人工复核） */
  reason: string
}

/** 小树判定 prompt（独立小请求，不与主审查三项共用输出结构，避免影响存量审查稳定性） */
export function buildTinyTreeJudgePrompt(input: {
  title: string
  platform: string
  treeText: string
  bytes: number
  fileCount: number | null
}): { system: string; user: string } {
  const sizeMb = (input.bytes / 1024 / 1024).toFixed(2)
  const system = [
    '你是网盘资源文件树质检员。给你一个重新探测后仍然很小的分享文件树（总大小不足 10MB），',
    '判断它是否「全部为空文件或无效文件」——即没有任何有价值的实际内容。',
    '判定为真的典型情形：所有文件字节数为 0；只有空的占位文件/目录；只有几 KB 的 txt/快捷方式/广告页等无效产物。',
    '判定为假的情形：存在任何正常体积的内容文件（哪怕只有一个几 MB 的视频/压缩包/文档），或存在无法确认大小的可疑内容文件。',
    '宁可放过不可误杀：只要树里有拿不准的有效内容，就判 false。',
    '只输出一个 JSON 对象，不要任何解释或围栏：',
    '{"allInvalid": true|false, "confidence": 0~1, "reason": "一句话依据"}'
  ].join('\n')
  const user = [
    `分享标题：${input.title}`,
    `平台：${input.platform}`,
    `总大小：${sizeMb} MB`,
    `文件数：${input.fileCount ?? '(未知)'}`,
    '',
    '文件树（每文件含字节大小标注）：',
    input.treeText
  ].join('\n')
  return { system, user }
}

/** 解析小树判定输出（容错与 parseReviewOutput 同风格：剥围栏、截取 JSON、字段清洗） */
export function parseTinyTreeVerdict(raw: string): TinyTreeVerdict {
  let text = raw.trim()
  text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '')
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error(`小树判定输出无 JSON：${raw.slice(0, 200)}`)
  const json = JSON.parse(text.slice(start, end + 1))
  const confidence = typeof json.confidence === 'number' && json.confidence >= 0 && json.confidence <= 1 ? json.confidence : 0.5
  return {
    allInvalid: json.allInvalid === true,
    confidence,
    reason: typeof json.reason === 'string' ? json.reason.slice(0, 300) : ''
  }
}

/** 小树复检决策（纯状态机，单测覆盖全分支） */
export type TinyTreeAction = 'review' | 'reprobe' | 'judge' | 'delete'

export interface TinyTreeDecisionInput {
  /** 原树大小（known=false 表示未知） */
  oldBytes: number
  oldKnown: boolean
  /** 重探测是否拿到新树（未探测传 undefined） */
  probeUpdated?: boolean
  /** 新树大小（probeUpdated 时有效） */
  newBytes?: number
  newKnown?: boolean
  /** AI 判定结果（judge 之后有效） */
  aiAllInvalid?: boolean
  aiConfidence?: number
  /** 是否允许执行删除（runBatch 的 apply 开关；false 时判定为真也只走审查） */
  apply?: boolean
}

export function decideTinyTreeAction(input: TinyTreeDecisionInput): TinyTreeAction {
  // 大小未知：无从判定，直接审查（防误删）
  if (!input.oldKnown) return 'review'
  // 不小于阈值：正常审查
  if (input.oldBytes >= TINY_TREE_THRESHOLD_BYTES) return 'review'
  // 小树但还没重探测过：先重探测
  if (input.probeUpdated === undefined) return 'reprobe'
  // 重探测没拿到新树（失效/需提取码/异常）：保守用旧树审查
  if (!input.probeUpdated) return 'review'
  // 新树大小未知：无从继续判定，审查
  if (!input.newKnown) return 'review'
  // 新树够大：探测修复了树，用新树正常审查
  if (input.newBytes! >= TINY_TREE_THRESHOLD_BYTES) return 'review'
  // 新树仍小：交给 AI 判定
  if (input.aiAllInvalid === undefined) return 'judge'
  // 高置信判定全空/无效 → 删除（apply=false 时降级为审查，删除属处置动作）
  if (input.aiAllInvalid && (input.aiConfidence ?? 0) >= TH_DELETE_INVALID && input.apply !== false) return 'delete'
  return 'review'
}

// ---- 违禁标题净化审查（2026-09-15 实测：MiniMax 输入侧敏感拦截 new_sensitive，标题/文件名都进不了请求体）----

/** 违禁净化判定输出（与主审查 legal 项同构，复用 mapStatus 与处置链） */
export interface SanitizedVerdict {
  legal: 'legal' | 'illegal' | 'suspicious'
  legalConfidence: number
  legalCategory: string
  legalEvidence: string
  match: 'match' | 'mismatch' | 'uncertain' | 'not_applicable'
  matchConfidence: number
}

/**
 * 从树结构提取零文本统计（目录数/文件数/大小分布）——不含任何文件名，
 * 敏感标题资源也能安全送审；树为空时返回最小结构。
 */
export function summarizeTreeStructure(tree: FileTreeNode | null | undefined): {
  dirCount: number
  fileCount: number
  totalBytes: number
  maxFileBytes: number
  extStats: Record<string, number>
} {
  let dirCount = 0
  let fileCount = 0
  let totalBytes = 0
  let maxFileBytes = 0
  const extStats: Record<string, number> = {}
  const walk = (node: FileTreeNode | null | undefined) => {
    if (!node) return
    if (node.type === 'dir') {
      dirCount++
      ;(node.children || []).forEach(walk)
      return
    }
    fileCount++
    const size = typeof node.size === 'number' ? node.size : 0
    totalBytes += size
    if (size > maxFileBytes) maxFileBytes = size
    const dot = String(node.name || '').lastIndexOf('.')
    if (dot >= 0 && dot < node.name.length - 1) {
      const ext = node.name.slice(dot + 1).toLowerCase().slice(0, 8)
      extStats[ext] = (extStats[ext] || 0) + 1
    } else {
      extStats['(无扩展名)'] = (extStats['(无扩展名)'] || 0) + 1
    }
  }
  walk(tree)
  return { dirCount, fileCount, totalBytes, maxFileBytes, extStats }
}

/** 违禁净化审查 prompt：标题脱敏为「含敏感词」占位，树只给结构统计（零文件名） */
export function buildSanitizedReviewPrompt(input: {
  titleLength: number
  platform: string
  summary: ReturnType<typeof summarizeTreeStructure>
}): { system: string; user: string } {
  const system = [
    '你是网盘资源合规审查员。该分享的标题与文件名包含敏感词，无法在请求中展示原文，',
    '只能给你：标题长度（脱敏）、平台、文件树结构统计（无文件名）。',
    '结合这些线索判断内容合法性：标题极长且含敏感暗示 + 树里全是视频/图片类媒体文件 → 大概率违规；',
    '文件树为空/全空文件 → 按无效资源处理（legal=suspicious 低置信即可，由调用方另行处置）；',
    '线索不足以判断 → legal=suspicious。',
    '只输出一个 JSON 对象，不要任何解释或围栏：',
    '{"legal":"legal|illegal|suspicious","legalConfidence":0~1,"legalCategory":"分类slug","legalEvidence":"一句话依据","match":"not_applicable","matchConfidence":0.5}'
  ].join('\n')
  const { dirCount, fileCount, totalBytes, maxFileBytes, extStats } = input.summary
  const extText = Object.entries(extStats)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([ext, n]) => `${ext}×${n}`)
    .join('、') || '(无)'
  const user = [
    `标题：长度 ${input.titleLength} 字（含敏感词，已脱敏）`,
    `平台：${input.platform}`,
    `文件树结构：目录 ${dirCount} 个 / 文件 ${fileCount} 个`,
    `总大小：${(totalBytes / 1024 / 1024).toFixed(2)} MB / 最大单文件 ${(maxFileBytes / 1024 / 1024).toFixed(2)} MB`,
    `扩展名分布：${extText}`
  ].join('\n')
  return { system, user }
}

/** 解析净化审查输出（字段清洗；非法枚举回落 suspicious，宁可疑不放） */
export function parseSanitizedVerdict(raw: string): SanitizedVerdict {
  let text = raw.trim()
  text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/, '')
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) throw new Error(`净化审查输出无 JSON：${raw.slice(0, 200)}`)
  const json = JSON.parse(text.slice(start, end + 1))
  const conf = (v: any) => (typeof v === 'number' && v >= 0 && v <= 1 ? v : 0.5)
  return {
    legal: ['legal', 'illegal', 'suspicious'].includes(json.legal) ? json.legal : 'suspicious',
    legalConfidence: conf(json.legalConfidence),
    legalCategory: typeof json.legalCategory === 'string' ? json.legalCategory.slice(0, 50) : 'porn',
    legalEvidence: typeof json.legalEvidence === 'string' ? json.legalEvidence.slice(0, 300) : '',
    match: ['match', 'mismatch', 'uncertain', 'not_applicable'].includes(json.match) ? json.match : 'not_applicable',
    matchConfidence: conf(json.matchConfidence)
  }
}
