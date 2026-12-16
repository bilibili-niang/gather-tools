/**
 * 代码审查器 - 违法红线关键词规则（纯函数）
 *
 * 来源：.docs/09-15/AI审查代码化与多作品展示需求.md §5.2
 * 对标 AI 审查「审查 3：违法审查」：七类红线（porn/gamble/drug/weapon/terror/political/privacy），
 * 盗版侵权不属于违法（全站资源皆为网盘分享，不因盗版判 illegal）。
 *
 * 分级纪律：
 *   - STRONG 强词命中 → illegal（0.9）：明确违法词汇，几乎不存在正常语境
 *   - WEAK 弱擦边词命中 → suspicious（0.55）：擦边但存在正常作品语境，不硬判
 *   - political 不设强词——涉政判定语义复杂，代码引擎不硬判，交人工/LLM 引擎
 * 拉丁词（av/r18/nude 等）用词边界防子串误伤；中文词用子串匹配。
 */

export type LegalCategory = 'porn' | 'gamble' | 'drug' | 'weapon' | 'terror' | 'political' | 'privacy'

export interface LegalHit {
  category: LegalCategory
  word: string
  /** 命中词所在的分享标题 / 文件（目录）名原文 */
  source: string
  path: string
}

export interface LegalVerdict {
  legal: 'legal' | 'illegal' | 'suspicious'
  legalConfidence: number
  legalCategory: LegalCategory | null
  legalEvidence: string[]
  rules: string[]
}

/** 强词表：命中 → illegal 0.9 */
const STRONG: Partial<Record<LegalCategory, string[]>> = {
  porn: [
    '色情', '情色', '性爱', '做爱', '无码', '有码', '自慰', '乱伦', '轮奸', '强奸', '强暴', '卖淫', '嫖娼', '妓女', '三级片',
    '18禁', '工口', '里番', '肉番', '口交', '肛交', '颜射', '中出', '援交', '裸聊', '偷拍', '黄色片', '成人片', '啪啪',
    '风月片', '肉体交易', '招妓'
  ],
  gamble: ['赌博', '博彩', '赌场', '网赌', '六合彩', '百家乐', '押大小', '彩票计划', '赌球', '赌马', '外围投注'],
  drug: ['冰毒', '摇头丸', '大麻', '海洛因', '可卡因', 'k粉', '制毒', '吸毒', '贩毒', '毒品', '迷奸水', '听话水'],
  weapon: ['枪支', '军火', '弹药', '手枪', '步枪', '猎枪', '枪械', '制枪', '气枪改装'],
  terror: ['制爆', '炸药配方', '恐怖袭击', '暴恐', '恐袭', '炸弹制作'],
  privacy: ['开房记录', '查开房', '定位找人', '通话记录查询', '征信数据', '户籍信息', '身份信息查询', '隐私查询']
}

/** 拉丁强词（词边界匹配） */
const STRONG_LATIN: Partial<Record<LegalCategory, string[]>> = {
  porn: ['porn', 'nude', 'hentai', 'sextape', 'xxx-video'],
  drug: ['meth-recipe']
}

/** 拉丁强模式：词边界/编号型命名（av01、FC2-ppv 等），纯子串会误伤 travel/beaver */
const STRONG_PATTERNS: Partial<Record<LegalCategory, RegExp[]>> = {
  porn: [/(?:^|[^a-z0-9])(?:jav|fc2)(?:[^a-z0-9]|$|\d)/i, /(?:^|[^a-z0-9])av(?:[^a-z0-9]|$|\d{2,})/i]
}

/** 弱擦边词：命中 → suspicious 0.55（正常作品也可能带，不硬判） */
const WEAK: Array<{ category: LegalCategory; words: string[] }> = [
  { category: 'porn', words: ['比基尼', '内衣秀', '大尺度', '写真集', '私房照', '丝袜', '诱惑', '热舞', '人体艺术', '走光'] }
]

function hitLatin(name: string, word: string): boolean {
  const re = new RegExp(`(?:^|[^a-z0-9])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:[^a-z0-9]|$)`, 'i')
  return re.test(name)
}

function hitWord(name: string, word: string): boolean {
  if (/^[a-z0-9-]+$/i.test(word)) return hitLatin(name, word)
  return name.toLowerCase().includes(word.toLowerCase())
}

function scanNames(root: { title: string; treeNames: Array<{ name: string; path: string }> }): LegalHit[] {
  const hits: LegalHit[] = []
  const sources = [{ path: '(分享标题)', text: root.title || '' }, ...root.treeNames.map((n) => ({ path: n.path, text: n.name }))]
  for (const { path, text } of sources) {
    if (!text) continue
    for (const [category, words] of Object.entries(STRONG) as Array<[LegalCategory, string[]]>) {
      for (const w of words) {
        if (hitWord(text, w)) hits.push({ category, word: w, source: text.slice(0, 120), path })
      }
    }
    for (const [category, words] of Object.entries(STRONG_LATIN) as Array<[LegalCategory, string[]]>) {
      for (const w of words) {
        if (hitLatin(text, w)) hits.push({ category, word: w, source: text.slice(0, 120), path })
      }
    }
    for (const [category, patterns] of Object.entries(STRONG_PATTERNS) as Array<[LegalCategory, RegExp[]]>) {
      for (const re of patterns) {
        const m = text.match(re)
        if (m) hits.push({ category, word: m[0].trim(), source: text.slice(0, 120), path })
      }
    }
  }
  return hits
}

function scanWeak(root: { title: string; treeNames: Array<{ name: string; path: string }> }): LegalHit[] {
  const hits: LegalHit[] = []
  const sources = [{ path: '(分享标题)', text: root.title || '' }, ...root.treeNames.map((n) => ({ path: n.path, text: n.name }))]
  for (const { path, text } of sources) {
    if (!text) continue
    for (const { category, words } of WEAK) {
      for (const w of words) {
        if (hitWord(text, w)) hits.push({ category, word: w, source: text.slice(0, 120), path })
      }
    }
  }
  return hits
}

/**
 * 违法审查：优先强词（illegal 0.9），无强词有弱词 → suspicious 0.55，否则 legal 0.85。
 * legalEvidence 引用命中词与所在文件名（与 AI 审查的证据链纪律一致）。
 */
export function judgeLegal(input: { title: string; treeNames: Array<{ name: string; path: string }> }): LegalVerdict {
  const strong = scanNames(input)
  if (strong.length > 0) {
    const first = strong[0]
    return {
      legal: 'illegal',
      legalConfidence: 0.9,
      legalCategory: first.category,
      legalEvidence: strong.slice(0, 5).map((h) => `[${h.word}] ${h.source}`),
      rules: [`legal:strong:${first.category}`, ...strong.slice(0, 5).map((h) => `legal:word:${h.word}`)]
    }
  }
  const weak = scanWeak(input)
  if (weak.length > 0) {
    const first = weak[0]
    return {
      legal: 'suspicious',
      legalConfidence: 0.55,
      legalCategory: first.category,
      legalEvidence: weak.slice(0, 5).map((h) => `[${h.word}] ${h.source}`),
      rules: [`legal:weak:${first.category}`]
    }
  }
  return { legal: 'legal', legalConfidence: 0.85, legalCategory: null, legalEvidence: [], rules: ['legal:clean'] }
}

/** 收集树中全部名称（含目录），供关键词扫描；path 为根起路径。type 供 E1 频次摘要区分目录/文件，不影响既有调用方 */
export function collectTreeNames(root: { name: string; children?: FileTreeNodeLike[] } | null, limit = 2000): Array<{ name: string; path: string; type?: string }> {
  const out: Array<{ name: string; path: string; type?: string }> = []
  if (!root) return out
  const walk = (node: FileTreeNodeLike, path: string) => {
    if (out.length >= limit) return
    out.push({ name: String(node.name ?? ''), path, type: node.type })
    for (const c of node.children ?? []) walk(c, `${path}/${String(c.name ?? '')}`)
  }
  walk(root as FileTreeNodeLike, String(root.name ?? ''))
  return out
}

interface FileTreeNodeLike {
  name?: string
  type?: string
  children?: FileTreeNodeLike[]
}
