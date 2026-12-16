/**
 * 代码审查器 - works 作品清单提取（纯函数，无 LLM/无网络）
 *
 * 来源：.docs/09-15/AI审查代码化与多作品展示需求.md §5.2
 * 对标 AI 审查「审查 4：作品清单识别」（AiReviewService/prompts.ts）的人类整理者视角：
 *   - 剧集每季独立一项（S01~S05 → 5 项，seasonNumber 必填）
 *   - 电影每部一项（蜘蛛侠/蜘蛛侠2/蜘蛛侠3 → 3 项，title 禁带范围词）
 *   - 无法分单元时以目录/标题名兜底一项
 * works 只能来自文件树真实目录/文件名（evidence 全部为真实路径）
 */
import type { FileTreeNode } from '@/schema/share/Share'

export interface RawWork {
  title: string
  kind: string
  /**
   * kind 判定置信度 0~1（M5-1 准入门槛，.docs/09-21/M5提链准入门槛需求.md）：
   * 结构硬信号（扩展名/季族/集号）0.75~0.9；强规则（作者：/小说 尾词）1.0；
   * 弱关键词猜测 0.6；无信号 other 0.3。<0.7 的 works 在序列化层拆入 rejectedWorks，
   * 不建 film/map 边、不富化，仅落 aiReviewResult 供人工复核。
   */
  confidence: number
  seasonNumber: number | null
  seasons: string | null
  episodes: number | null
  evidence: string
  sizeHint: string | null
}

// ---- 扩展名分类 ----
const VIDEO_EXT = /\.(mp4|mkv|avi|rmvb|rm|wmv|mpg|mpeg|flv|mov|m2ts|ts|webm|vob|iso)$/i
const AUDIO_EXT = /\.(mp3|flac|wav|ape|aac|ogg|m4a|wma)$/i
const EBOOK_EXT = /\.(pdf|epub|mobi|azw3|azw|djvu|caj)$/i
const SOFTWARE_EXT = /\.(exe|dmg|msi|pkg|apk|appimage|deb|rpm)$/i
const DOC_EXT = /\.(docx?|pptx?|xlsx?|csv|chm)$/i
const ARCHIVE_EXT = /\.(rar|zip|7z|tar|gz)$/i
/** 图片文件（漫画散页/画集）：zip 内无法穿透，靠目录名与散图计数识别漫画 */
const IMAGE_EXT = /\.(jpg|jpeg|png|gif|webp|bmp)$/i

// ---- 季标记识别 ----
const CN_DIGIT: Record<string, number> = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 }

/** 中文数字（一~九十九）或阿拉伯数字 → 数值；解析失败返回 null */
export function parseCnNumber(s: string): number | null {
  const t = s.trim()
  if (/^\d{1,3}$/.test(t)) return Number(t)
  if (t === '十') return 10
  const m10 = t.match(/^([一二三四五六七八九])?十([一二三四五六七八九]?)$/)
  if (m10) return (m10[1] ? CN_DIGIT[m10[1]] : 1) * 10 + (m10[2] ? CN_DIGIT[m10[2]] : 0)
  if (CN_DIGIT[t] != null) return CN_DIGIT[t]
  return null
}

/**
 * 从名称中识别季号（S01 / 第X季 / Season N / 「N季」）。
 * 「1-5季」等范围段先剥再匹配，防把 5 当季号。
 */
export function matchSeasonMarker(name: string): number | null {
  let m = name.match(/(?:^|[^a-z0-9])s(\d{1,2})(?:e\d{1,3})?(?![a-z0-9])/i)
  if (m) return Number(m[1])
  m = name.match(/第\s*([0-9一二三四五六七八九十两]+)\s*季/i)
  if (m) return parseCnNumber(m[1])
  m = name.match(/season\s*(\d{1,2})/i)
  if (m) return Number(m[1])
  const stripped = name.replace(/\d{1,2}\s*[-~～到至]\s*\d{1,2}\s*季/g, ' ')
  m = stripped.match(/(?:^|[\s._\-[【(（])?(\d{1,2})\s*季(?:$|[\s._\-\]】)）])/)
  if (m) return Number(m[1])
  return null
}

/** 集号识别（SxxEyy / 第N集 / EPyy）→ 最大集号 */
function matchEpisodeNumber(name: string): number | null {
  let m = name.match(/(?:^|[^a-z0-9])s\d{1,2}e(\d{1,3})(?![a-z0-9])/i)
  if (m) return Number(m[1])
  m = name.match(/第\s*(\d{1,3})\s*[集话話回]/)
  if (m) return Number(m[1])
  m = name.match(/(?:^|[^a-z0-9])ep?(\d{1,3})(?![a-z0-9])/i)
  if (m) return Number(m[1])
  return null
}

/** 课程/教程标记（视频按「讲/课时/Lesson」组织 → kind=course，不做多作品拆分） */
const COURSE_MARKER = /(第\s*\d{1,3}\s*[讲课时]|课时\s*\d{1,3}|\d{1,3}\s*讲(?![期放])|lesson\s*\d+|chapter\s*\d+|课程|教程)/i

// ---- 噪声清洗（保留可读性，不破坏中英文主体）----
const NOISE_TAG = new RegExp(
  [
    '4k|8k|2k|2160p|1080[pi]|720p|480p|h\\.?26[45]|x\\.?26[45]|hevc|avc|web-?dl|webrip|blu-?ray|bdrip|hdr10?|dolby|dts(-hd)?|aac\\d?(\\.\\d)?|flac|ac3|truehd|atmos',
    '60帧|高清|超清|蓝光|原盘|无水印|完整版|全集|中字|双语|双字|官中|官译|国语|粤语|台配|简体|繁体|字幕|压制|内置|内嵌|内封|外挂|特效|典藏版|修复版|加长版|导演剪辑|纪念版|remux|remaster(ed)?',
    '国英双音|国英双语|默认国音|多音轨|多字幕|音轨|配音|重置版?|重制版?|豪华中文版|中文版|打包|存档'
  ].join('|'),
  'gi'
)

/** 剥扩展名/画质编码噪声/组名后缀/集号标记/范围词，保留主标题可读形态 */
export function stripNoise(raw: string): string {
  let s = String(raw ?? '')
    .replace(/\.[a-z0-9]{1,5}$/i, '')
    .replace(/[@＠].*$/, '')
    .replace(/（[^（]*）|\([^()]*\)|【[^【]*】|\[[^\[\]]*\]/g, ' ')
    .replace(NOISE_TAG, ' ')
    .replace(/\s*[._·]+\s*/g, ' ')
    .replace(/(?:^|[^a-z0-9])s\d{1,2}e\d{1,3}(?![a-z0-9])/gi, ' ')
    .replace(/第\s*\d{1,4}\s*[集话話回]/g, ' ')
    .replace(/(?:^|[^a-z0-9])ep?\d{1,4}(?![a-z0-9])/gi, ' ')
    .replace(/[丨〓●★☆※■◆▲▼◎◇♦♠♣♥~··]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  // 范围词残留（1-5季 / 全5季 / 1-3部 / 三部曲 / 合集）——作品 title 禁带范围词
  s = s
    .replace(/\d{1,2}\s*[-~～到至]\s*[0-9一二三四五六七八九十]{1,3}\s*[季部]/g, ' ')
    .replace(/全\s*[0-9一二三四五六七八九十]{1,3}\s*[季部]/g, ' ')
    .replace(/[0-9一二三四五六七八九十]{1,3}\s*部曲/g, ' ')
    .replace(/合集/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  // 版本尾缀（foundation v1 / 某资源_v2）——同一作品的压制版本，不是识别信息
  s = s.replace(/(?:\s|[._-])v\d{1,2}$/i, '').trim()
  return s.replace(/^[-_.、,，。:：|]+|[-_.、,，。:：|]+$/g, '').trim()
}

/** 分卷/分片标记（cd1 / part2 / disc / 上 / 下 / vol.2）——多分片=同一作品的本地拆分，不是多部 */
const PART_MARKER = /(?:\b(?:cd|disc|dvd|part|pt|vol)\s*[._-]?\s*\d{1,2}|[._\-\s(（]?[上下])$/i

// ---- 树工具 ----

function joinPath(parent: string, name: string): string {
  return parent ? `${parent}/${name}` : name
}

function walk(node: FileTreeNode, visit: (n: FileTreeNode) => void): void {
  visit(node)
  for (const c of node.children ?? []) walk(c, visit)
}

/** 树统计：文件/目录数与扩展名类别计数（category、match uncertain、kind 判定输入） */
export interface TreeStats {
  fileCount: number
  dirCount: number
  video: number
  audio: number
  ebook: number
  software: number
  doc: number
  archive: number
  image: number
  courseMarked: number
  seasonMarked: number
  episodeMarked: number
}

export function analyzeTree(root: FileTreeNode | null): TreeStats {
  const stats: TreeStats = { fileCount: 0, dirCount: 0, video: 0, audio: 0, ebook: 0, software: 0, doc: 0, archive: 0, image: 0, courseMarked: 0, seasonMarked: 0, episodeMarked: 0 }
  if (!root) return stats
  walk(root, (n) => {
    if (n.type === 'dir') {
      stats.dirCount++
      return
    }
    stats.fileCount++
    const name = String(n.name ?? '')
    if (VIDEO_EXT.test(name)) stats.video++
    else if (AUDIO_EXT.test(name)) stats.audio++
    else if (EBOOK_EXT.test(name)) stats.ebook++
    else if (SOFTWARE_EXT.test(name)) stats.software++
    else if (DOC_EXT.test(name)) stats.doc++
    else if (IMAGE_EXT.test(name)) stats.image++
    else if (ARCHIVE_EXT.test(name)) stats.archive++
    if (COURSE_MARKER.test(name)) stats.courseMarked++
    if (matchSeasonMarker(name) != null) stats.seasonMarked++
    if (matchEpisodeNumber(name) != null) stats.episodeMarked++
  })
  return stats
}

/** 子树内媒体文件数（video/audio/ebook/software/doc/image） */
function mediaFileCount(node: FileTreeNode): number {
  let n = 0
  walk(node, (x) => {
    if (x.type !== 'file') return
    const name = String(x.name ?? '')
    if (VIDEO_EXT.test(name) || AUDIO_EXT.test(name) || EBOOK_EXT.test(name) || SOFTWARE_EXT.test(name) || DOC_EXT.test(name) || IMAGE_EXT.test(name)) n++
  })
  return n
}

/** 子树字节合计；任一文件缺 size 返回 null（sizeHint 只在可信时给） */
function sumSize(node: FileTreeNode): number | null {
  let total = 0
  let known = true
  walk(node, (x) => {
    if (x.type !== 'file') return
    if (typeof x.size === 'number') total += x.size
    else known = false
  })
  return known ? total : null
}

export function humanSize(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)}GB`
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(0)}MB`
  return `${bytes}B`
}

/** 子树主扩展形态：video/music/book/software/image/other（image 主导 + 漫画标记 → comic；video 是否 tv 由调用方按集/季标记定） */
function kindOfSubtree(node: FileTreeNode): string {
  let video = 0, audio = 0, ebook = 0, software = 0, doc = 0, image = 0
  walk(node, (x) => {
    if (x.type !== 'file') return
    const name = String(x.name ?? '')
    if (VIDEO_EXT.test(name)) video++
    else if (AUDIO_EXT.test(name)) audio++
    else if (EBOOK_EXT.test(name)) ebook++
    else if (SOFTWARE_EXT.test(name)) software++
    else if (DOC_EXT.test(name)) doc++
    else if (IMAGE_EXT.test(name)) image++
  })
  const dominant = Math.max(video, audio, ebook, software, doc, image)
  if (dominant === 0) return 'other'
  if (video === dominant) return 'video'
  if (audio === dominant) return 'music'
  if (ebook === dominant) return 'book'
  if (software === dominant) return 'software'
  if (image === dominant) return isComicTree(String(node.name ?? ''), { image, video, ebook, audio }) ? 'comic' : 'other'
  return 'other'
}

/**
 * 漫画强标记词：目录/文件名直判 comic（zip/rar 兜底形态的主依据）。
 * 「卷」「番外」单字极易误伤影视命名，不进标记词；
 * 「汉化」单独出现是游戏/软件 patch 语义（实测《爱丽丝：疯狂回归》游戏汉化包误判），
 * 只认「汉化组/漢化組」（几乎只在漫画/动漫领域）。
 */
const COMIC_STRONG_MARKER = /漫画|畫|comic|manhua|manhwa|manga|汉化组|漢化組|条漫|單行本|单行本|画集|cg集|cg合集/i

/** 目录/标题关键词形态兜底（纯压缩包/无扩展名树用；comic 在 book 前防「漫画+图书」双命中归 book） */
const KIND_KEYWORDS: Array<[RegExp, string]> = [
  [/游戏|game/i, 'game'],
  [/软件|software|程序/i, 'software'],
  [/教程|课程|网课|培训/i, 'course'],
  [COMIC_STRONG_MARKER, 'comic'],
  [/电子书|图书|小说|epub/i, 'book'],
  [/音乐|无损|歌曲/i, 'music']
]

/**
 * M5-2 强规则：命中即确定性判定（confidence=1.0），优先于弱关键词。
 * 「作者：xxx」后缀与「xxx小说」尾词是书籍的命名级强信号（0920 抽检 #63/#65 实测命中）；
 * 全半角冒号都认。漫画互斥由弱规则链路的顺序保证（comic 在 book 前）。
 */
const KIND_STRONG_RULES: Array<[RegExp, string]> = [[/作者[：:].+小说|.+小说$/i, 'book']]

/**
 * 弱关键词命中 confidence（M5-1 门槛下 <0.7 → 不建边）：目录名词汇猜测产出过大量
 * ~80% 精度的噪声边（M4 抽检结论），降级为 rejectedWorks 待 M5-4 剔除池/人工复核
 */
export const WORK_CONFIDENCE = {
  /** 强规则（命名级确定信号） */
  strong: 1.0,
  /** 结构硬信号：扩展名多数派 / 季族 / 集号计数（season family 略高） */
  structural: 0.85,
  structuralFamily: 0.9,
  /** 散图占比推 comic（isComicTree 无标记词路径） */
  comicScatter: 0.75,
  /** 课程标记（第N讲/课时）文件主导 */
  courseMarked: 0.8,
  /** 弱关键词猜测 */
  keywordGuess: 0.6,
  /** 无任何信号 */
  noSignal: 0.3
} as const

/** other 形态按名称关键词修正 kind：先强规则后弱关键词，返回 null=无信号。
 *  comic 强标记词是域独有信号（汉化组/单行本/画集…）给 structural 档；其余弱猜测 keywordGuess 档（M5-1 下不建边） */
function kindByKeywords(name: string): { kind: string; confidence: number } | null {
  for (const [re, k] of KIND_STRONG_RULES) {
    if (re.test(name)) return { kind: k, confidence: WORK_CONFIDENCE.strong }
  }
  for (const [re, k] of KIND_KEYWORDS) {
    if (re.test(name)) return { kind: k, confidence: k === 'comic' ? WORK_CONFIDENCE.structural : WORK_CONFIDENCE.keywordGuess }
  }
  return null
}

// ---- M5-4 资源类型准入（剔除池，.docs/09-21/M5提链准入门槛需求.md）----

/** 纯带货/引流标记（分享标题级）；「福利」单字误伤率高，按 PRD 词表执行 */
const PROMO_SPAM_MARKER = /抽奖|中奖|广告|福利|红包|优惠券|砍价|秒杀/i
/** 伪标题标记（作品标题级） */
const JUNK_TITLE_MARKER = /测试|test|demo|tmp/i

/**
 * 明显非资源的 works 剔除判定（纯函数）：
 *   - 纯课程：课程标记文件 ≥3 且无任何视频 → 整组剔除（教学资源不拆作品边）
 *   - 纯带货：分享标题含引流词 → 整组剔除（资源本身是引流壳）
 *   - 伪标题：作品标题 <3 字或含 测试/test/demo/tmp → 单项剔除
 * 返回 Map<works 下标, 剔除原因>；命中者不建边，落 aiReviewResult.droppedWorks。
 */
export function judgeDroppable(works: RawWork[], stats: TreeStats, shareTitle: string): Map<number, string[]> {
  const out = new Map<number, string[]>()
  if (works.length === 0) return out
  const pureCourse = stats.courseMarked >= 3 && stats.video === 0
  const promoSpam = PROMO_SPAM_MARKER.test(String(shareTitle ?? ''))
  works.forEach((w, i) => {
    const reasons: string[] = []
    if (pureCourse) reasons.push('pure-course')
    if (promoSpam) reasons.push('promo-spam')
    const t = String(w.title ?? '').trim()
    if (t.length < 3 || JUNK_TITLE_MARKER.test(t)) reasons.push('junk-title')
    if (reasons.length) out.set(i, reasons)
  })
  return out
}

/** 漫画树判定：名称强标记直判，或散图占比高且无其他媒体形态（画集/条漫散页） */
function isComicTree(name: string, stats: { image: number; video: number; ebook: number; audio: number }): boolean {
  if (COMIC_STRONG_MARKER.test(name)) return true
  if (stats.image >= 10 && stats.video === 0 && stats.ebook === 0 && stats.audio === 0) return true
  return false
}

// ---- works 提取主逻辑 ----

interface SeasonGroup {
  seasonNumber: number
  node: FileTreeNode
  path: string
}

/**
 * 在一个目录内收集季分组：优先子目录名带季标记；无则用子视频文件名的 SxxE 季标记归组。
 * 返回按季号升序的分组（季号去重）。
 */
function collectSeasonGroups(dir: FileTreeNode, dirPath: string): SeasonGroup[] {
  const map = new Map<number, SeasonGroup>()
  for (const c of dir.children ?? []) {
    if (c.type !== 'dir') continue
    const n = matchSeasonMarker(String(c.name ?? ''))
    if (n != null && !map.has(n)) map.set(n, { seasonNumber: n, node: c, path: joinPath(dirPath, c.name) })
  }
  if (map.size === 0) {
    for (const c of dir.children ?? []) {
      if (c.type !== 'file' || !VIDEO_EXT.test(String(c.name ?? ''))) continue
      const n = matchSeasonMarker(String(c.name ?? ''))
      if (n == null || map.has(n)) continue
      map.set(n, { seasonNumber: n, node: dir, path: joinPath(dirPath, String(c.name ?? '')) })
    }
  }
  return [...map.values()].sort((a, b) => a.seasonNumber - b.seasonNumber)
}

/** 季目录/散文件组的集数估算：E 号最大值 > 视频文件数 > null */
function countEpisodes(node: FileTreeNode): number | null {
  let maxE: number | null = null
  let videoCount = 0
  walk(node, (x) => {
    if (x.type !== 'file') return
    const name = String(x.name ?? '')
    if (!VIDEO_EXT.test(name)) return
    videoCount++
    const e = matchEpisodeNumber(name)
    if (e != null && (maxE == null || e > maxE)) maxE = e
  })
  if (maxE != null) return maxE
  return videoCount > 0 ? videoCount : null
}

/** 剥季标/孤立字母（Pack 剧名规整用：「G 哥谭 1-5季」→「哥谭」） */
function stripSeasonWords(s: string): string {
  return s
    .replace(/第\s*[0-9一二三四五六七八九十两]+\s*季/gi, ' ')
    .replace(/(?:^|[^a-z0-9])s\d{1,2}(?![a-z0-9])/gi, ' ')
    .replace(/season\s*\d{1,2}/gi, ' ')
    .replace(/\d{1,2}\s*季/g, ' ')
    .replace(/(?:^|\s)[a-z](?=\s|$)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

const EXTRA_DIR = /(花絮|特典|extras?|sample|预告|trailer|menu|字幕(?!组))/i

/** 标题候选择名：优先汉字名（外层先看，站点以中文名为准），无汉字取最内层有文字的 */
function pickTitleCandidate(candidates: string[]): string {
  const cleaned = candidates.map((c) => stripNoise(c)).filter((c) => c.length >= 2)
  const han = cleaned.find((c) => /\p{Script=Han}/u.test(c))
  return han ?? [...cleaned].reverse()[0] ?? ''
}

/**
 * 剥防爬插入字母（2026-12-04 E3）：网盘资源把干扰大写字母插进汉字串（D斗L罗D大L陆J绝S世T唐M门）。
 * 只剥「汉字之间」的孤立单字母——这条规则明确安全：A计划/IT狂人/DNA恋人 的字母都不在两汉字之间。
 * 开头单字母（D斗破阴阳宅 vs A计划）形式相同、无法靠字符串区分，交给 pickTitleCandidateWithRef
 * 用 shareTitle 参照判断（见下）。
 * 不动年份数字（与 stripNoise 保留年份的语义一致，区别于 cleanName 会剥年份）。
 */
export function deinterfereTitle(raw: string): string {
  const s = String(raw ?? '')
  if (!s) return ''
  // 哆啦A梦是合法片名但 A 恰在两汉字之间（与 enrich.ts normalizeWorkQueryTitle 同款保护）
  const protectedInput = s.replace(/哆啦A梦/giu, '哆啦AAA梦')
  return protectedInput
    // 仅剥汉字之间的孤立单字母（前后均为汉字）：斗L罗 → 斗罗；不碰开头 A计划、连续块 IT狂人
    .replace(/(?<=[\p{Script=Han}])[A-Za-z](?=[\p{Script=Han}])/gu, '')
    // 剥完后汉字可能被空格切开（cleanName 行为），粘回去
    .replace(/(?<=[\p{Script=Han}])\s+(?=[\p{Script=Han}])/gu, '')
    .replace(/哆啦aaa梦/giu, '哆啦A梦')
    .trim()
}

/**
 * 日期/纯数字型标题判定（2026-12-09）：采集目录常以「2026年11月20日」「20261120」
 * 「2026-11-20」命名，这类串有信息量（数字）却毫无作品语义。若作为 shareTitle 参照或
 * 作品名候选，会因「自重合加成」压过文件树里的真实剧名（初雪落临川第一季），导致 AI
 * 把日期当片名、match 误判 mismatch。只认纯日期形态，保护「2020东京奥运」「A计划」等合法名。
 */
export function isDateLikeTitle(raw: string): boolean {
  const s = String(raw ?? '').trim()
  if (!s) return false
  return /^\d{4}\s*年\s*\d{1,2}\s*月\s*\d{1,2}\s*日?$/.test(s)
    || /^\d{4}[-.]\d{1,2}[-.]\d{1,2}$/.test(s)
    || /^\d{6,8}$/.test(s)
}

/**
 * 参照 shareTitle 的候选打分（2026-12-04 E3）：
 * 原 pickTitleCandidate 用「有汉字即可」低门槛，D斗🍍（含"斗"）会击败同在候选里的完整剧名。
 * 这里先对候选做去干扰，再按信息量 + 与 shareTitle 的重合度打分，让完整剧名胜出。
 * 2026-12-09：日期型 shareTitle/候选不参与参照打分（采集日期无作品语义，见 isDateLikeTitle）。
 */
export function pickTitleCandidateWithRef(candidates: string[], shareTitle: string): string {
  const refRaw = stripNoise(String(shareTitle ?? ''))
  const refIsDate = isDateLikeTitle(refRaw) || isDateLikeTitle(String(shareTitle ?? ''))
  const ref = deinterfereTitle(refRaw)
  // 汉字+数字实义串（去掉所有字母与标点）——用于判定候选是否为 shareTitle 的干扰投影
  const hanBody = (s: string) => s.match(/[\p{Script=Han}\d]/gu)?.join('') ?? ''
  const refBody = refIsDate ? '' : hanBody(ref)

  const scored = candidates
    .map((c) => {
      const cleaned = stripNoise(String(c ?? ''))
      if (cleaned.length < 2) return ''
      // 日期型候选直接排除（它不是作品名；文件树里真实剧名会在其它候选里）
      if (isDateLikeTitle(cleaned)) return ''
      const body = hanBody(deinterfereTitle(cleaned))
      // 开头孤立字母：候选 D斗破阴阳宅 vs shareTitle 斗破阴阳宅——汉字串一致但候选多了 D，
      // 判定为干扰投影，用 shareTitle 形态。A计划 的 A 在 shareTitle 里也有，不算投影，保留。
      const lead = cleaned.match(/^([A-Za-z])\s*(?=[\p{Script=Han}])/u)
      const refLead = refRaw.match(/^([A-Za-z])\s*(?=[\p{Script=Han}])/u)
      const isProjection = !!lead && !refLead && refBody.length >= 2 && body === refBody
      if (isProjection && !refIsDate) return ref || cleaned
      return cleaned
    })
    .filter(Boolean)
  // 候选全被排除（只剩日期/超短串）时回退原候选：此时无真实剧名可用，宁可保留原行为也不返回空
  // （返回空会让 extractWorks fallback 到 stripNoise(shareTitle)，日期标题反而更容易上屏）
  if (!scored.length) return pickTitleCandidate(candidates)

  // 打分：汉字+数字实义字符数（信息量）为主，与 shareTitle 的公共子串长度为辅；
  // 日期型 ref 无作品语义 → overlap 一律 0（否则日期自重合会压过真实剧名）
  const score = (s: string): number => {
    const body = hanBody(deinterfereTitle(s))
    let overlap = 0
    if (!refIsDate && refBody.length >= 2 && body.length >= 2) {
      // 最长公共子串长度（O(n²) 但候选仅个位数、长度 <100）
      for (let i = 0; i < body.length; i++) {
        for (let j = i + 1; j <= body.length; j++) {
          if (refBody.includes(body.slice(i, j))) overlap = Math.max(overlap, j - i)
        }
      }
    }
    return body.length * 10 + overlap * 3
  }
  return scored.reduce((best, cur) => (score(cur) > score(best) ? cur : best), scored[0])
}

/**
 * 季族判定：≥2 个季分组，且全部媒体子目录/视频文件统一带季标（命名家族）。
 * 防误判合集：兄弟目录各自异名（网球王子合集下 OVA 第一季/剧场版/正篇并存）不算季族，走单元拆分。
 */
function isUniformSeasonFamily(dir: FileTreeNode, groups: SeasonGroup[]): boolean {
  if (groups.length < 2) return false
  for (const c of dir.children ?? []) {
    const name = String(c.name ?? '')
    if (c.type === 'dir') {
      if (mediaFileCount(c) === 0) continue
      if (matchSeasonMarker(name) == null) return false
    } else if (VIDEO_EXT.test(name) && matchSeasonMarker(name) == null) {
      return false
    }
  }
  return true
}

/** 季分组 → 每季一项 works（剧名统一，episodes/sizeHint 按季子树估算） */
function packWorks(groups: SeasonGroup[], showName: string): RawWork[] {
  return groups.slice(0, 20).map((g) => {
    const size = sumSize(g.node)
    return {
      title: `${showName} 第${g.seasonNumber}季`,
      kind: 'tv',
      confidence: WORK_CONFIDENCE.structuralFamily,
      seasonNumber: g.seasonNumber,
      seasons: `S${String(g.seasonNumber).padStart(2, '0')}`,
      episodes: countEpisodes(g.node),
      evidence: g.path.slice(0, 300),
      sizeHint: size != null && size > 0 ? humanSize(size) : null
    }
  })
}

/** 散文件树里第一个带季标记的视频文件（无季目录时的季号来源） */
function firstSeasonFromFile(root: FileTreeNode): number | null {
  let found: number | null = null
  walk(root, (x) => {
    if (found != null || x.type !== 'file') return
    const name = String(x.name ?? '')
    if (VIDEO_EXT.test(name)) found = matchSeasonMarker(name)
  })
  return found
}

/**
 * 纯编号视频文件（「154 4K.mp4」「002.mkv」）：可能是分集，也可能是数字片名电影（1917）。
 * 仅在**同目录 ≥3 个**这类文件时按分集族处理（见 extractWorks），单个文件仍按作品名走。
 */
function isEpisodeNumberFileName(name: string): boolean {
  if (!VIDEO_EXT.test(name)) return false
  return /^\d{1,4}$/.test(stripNoise(name).replace(/\s/g, ''))
}

/**
 * 文件树 → works 清单（对标 AI 审查 4 的确定性实现）。
 * 优先级：单子链下钻（剥无信息包装层）> 根级季族（全部媒体兄弟统一带季标）>
 *          顶层媒体单元拆分（≥2 个，单元内嵌套季族再展开）> 单作品兜底。
 */
export function extractWorks(root: FileTreeNode | null, shareTitle: string): RawWork[] {
  if (!root) return []
  const rootName = String(root.name ?? '')

  // 0. 单子链下钻：每层只有一个媒体子项时继续下钻（网盘 id 包装层/无信息壳），沿途收集候选名
  const nameCandidates = [rootName]
  let eff = root
  for (;;) {
    const children = eff.children ?? []
    const mediaDirs = children.filter((c) => c.type === 'dir' && mediaFileCount(c) > 0)
    const mediaFiles = children.filter((c) => c.type === 'file' && (VIDEO_EXT.test(String(c.name ?? '')) || AUDIO_EXT.test(String(c.name ?? '')) || EBOOK_EXT.test(String(c.name ?? '')) || SOFTWARE_EXT.test(String(c.name ?? ''))))
    if (mediaDirs.length + mediaFiles.length !== 1) break
    const next = mediaDirs[0] ?? mediaFiles[0]
    nameCandidates.push(String(next.name ?? ''))
    eff = next
  }
  const effName = String(eff.name ?? '')

  // 1. 根级季族：S01..S05（或 第X季/散文件 SxxExx）统一命名 → 剧名 + 每季一项
  const rootGroups = collectSeasonGroups(eff, effName)
  if (isUniformSeasonFamily(eff, rootGroups)) {
    const picked = pickTitleCandidateWithRef([...nameCandidates, shareTitle], shareTitle)
    const showName = stripSeasonWords(picked) || picked || stripNoise(shareTitle) || rootName
    return packWorks(rootGroups, showName)
  }

  const stats = analyzeTree(eff)
  const rootSeason = matchSeasonMarker(rootName)
  const effSeason = matchSeasonMarker(effName)
  const firstDir = (eff.children ?? []).find((c) => c.type === 'dir')
  const childSeason = firstDir ? matchSeasonMarker(String(firstDir.name ?? '')) : null
  const seasonNumber = rootSeason ?? effSeason ?? childSeason ?? (stats.episodeMarked > 0 ? firstSeasonFromFile(eff) : null)

  // 2. 顶层媒体单元拆分（≥2 个可分单元且非分卷/分集 → 每单元一项）。
  //    文件级单元只拆视频/电子书（不同名=不同部）；音频按整册、软件/文档不拆（setup+crack=同一部软件）
  const children = (eff.children ?? []).filter((c) => (c.type === 'file' ? true : (c.children ?? []).length > 0))
  const isSplittableFile = (name: string) => VIDEO_EXT.test(name) || EBOOK_EXT.test(name)
  const mediaUnits = children.filter((c) => (c.type === 'file' ? isSplittableFile(String(c.name ?? '')) : mediaFileCount(c) > 0))
  let meaningfulUnits = mediaUnits.length >= 2 ? mediaUnits.filter((c) => !EXTRA_DIR.test(String(c.name ?? ''))) : mediaUnits

  // 松散分集文件族（「151 4K.mp4」「154 1080p.mkv」…，无 第N集/SxxEyy 标记）：
  // 同一目录下 ≥3 个纯编号视频是同一部剧的分集，不是多部作品。
  // 2026-12-12 实证：斗罗大陆2 树 151~168 被拆成 18 个数字作品（154/155/156…），
  // 各自富化成 TMDB 同名数字电影，首页出现一堆无法辨认的「154/155」卡。
  const looseEpisodeFiles = meaningfulUnits.filter(
    (u) => u.type === 'file' && isEpisodeNumberFileName(String(u.name ?? ''))
  )
  const hasLooseEpisodeFamily = looseEpisodeFiles.length >= 3

  // 纯编号文件族（001.mkv / 002.mkv…）= 同一作品的分集，收敛为单一作品（集数=文件数），不是多部
  if (meaningfulUnits.length >= 2 && meaningfulUnits.every((u) => u.type === 'file')) {
    const bare = meaningfulUnits.map((u) => stripNoise(String(u.name ?? '')).replace(/\s/g, ''))
    if (bare.every((b) => /^\d{0,4}$/.test(b)) && bare.some((b) => b.length > 0)) {
      const title = pickTitleCandidateWithRef([...nameCandidates, shareTitle], shareTitle) || effName
      if (!title) return []
      const size = sumSize(eff)
      return [
        {
          title,
          kind: 'tv',
          confidence: WORK_CONFIDENCE.structural,
          seasonNumber: null,
          seasons: null,
          episodes: meaningfulUnits.length,
          evidence: joinPath(rootName, effName).slice(0, 300),
          sizeHint: size != null && size > 0 ? humanSize(size) : null
        }
      ]
    }
  }

  // 顶层全是目录时，目录内部的「第N集」是各剧自己的分集，不应反过来阻止顶层按剧拆单元
  // （2026-12-12 实证：短剧更新目录22 的 20 个剧名目录因内部集号标记被判成单作品「22 第7季」）
  const allUnitsAreDirs = meaningfulUnits.length > 0 && meaningfulUnits.every((u) => u.type === 'dir')
  if (
    meaningfulUnits.length >= 2 &&
    !hasLooseEpisodeFamily &&
    (stats.episodeMarked === 0 || allUnitsAreDirs) &&
    stats.courseMarked === 0
  ) {
    const works: RawWork[] = []
    const seen = new Set<string>()
    let truncatedByParts = false
    for (const unit of meaningfulUnits) {
      const unitPath = joinPath(effName, String(unit.name ?? ''))
      // 单元自身是季族目录（合集/剧名/S01..S05）→ 嵌套展开为「单元名 第N季」
      if (unit.type === 'dir') {
        const nestedGroups = collectSeasonGroups(unit, unitPath)
        if (isUniformSeasonFamily(unit, nestedGroups)) {
          const pickedU = pickTitleCandidateWithRef([String(unit.name ?? ''), shareTitle], shareTitle)
          const showName = stripSeasonWords(pickedU) || pickedU || String(unit.name ?? '')
          for (const w of packWorks(nestedGroups, showName)) {
            if (seen.has(w.title.toLowerCase())) continue
            seen.add(w.title.toLowerCase())
            works.push(w)
          }
          truncatedByParts = true
          continue
        }
      }
      const title = stripNoise(String(unit.name ?? '')) || String(unit.name ?? '').trim()
      if (!title) continue
      const dedupKey = title.toLowerCase()
      if (seen.has(dedupKey)) continue
      seen.add(dedupKey)
      const size = sumSize(unit)
      let dominant: string
      if (unit.type === 'dir') dominant = kindOfSubtree(unit)
      else {
        const n = String(unit.name ?? '')
        dominant = VIDEO_EXT.test(n) ? 'video' : EBOOK_EXT.test(n) ? 'book' : AUDIO_EXT.test(n) ? 'music' : SOFTWARE_EXT.test(n) ? 'software' : 'other'
      }
      const unitSeason = matchSeasonMarker(String(unit.name ?? ''))
      // video 按季标分 tv/movie；其余形态直用；other（纯压缩包/无扩展）按名称关键词修正（漫画/课程/游戏等）
      let kind: string
      let confidence: number = WORK_CONFIDENCE.structural
      if (dominant === 'video') kind = unitSeason != null ? 'tv' : 'movie'
      else if (dominant === 'other') {
        const kw = kindByKeywords(String(unit.name ?? ''))
        kind = kw?.kind ?? 'other'
        confidence = kw?.confidence ?? WORK_CONFIDENCE.noSignal
      } else kind = dominant
      works.push({
        title,
        kind,
        confidence,
        seasonNumber: kind === 'tv' && unitSeason != null ? unitSeason : null,
        seasons: kind === 'tv' && unitSeason != null ? `S${String(unitSeason).padStart(2, '0')}` : null,
        episodes: kind === 'tv' && unit.type === 'dir' ? countEpisodes(unit) : null,
        evidence: unitPath.slice(0, 300),
        sizeHint: size != null && size > 0 ? humanSize(size) : null
      })
      if (works.length >= 20) break
    }
    // 分卷合并：全部单元剥分卷标记后同名（英雄本色cd1/cd2、某课上下）→ 收敛为单作品。
    // 季族展开过的单元组不合并（每季本就该是独立一项）
    if (works.length >= 2 && !truncatedByParts) {
      const bases = works.map((w) => w.title.replace(PART_MARKER, '').trim().toLowerCase())
      const allParts = bases.length >= 2 && new Set(bases).size === 1 && works.every((w) => PART_MARKER.test(w.title))
      if (!allParts) return works
    } else if (works.length >= 2) {
      return works
    }
  }

  // 3. 单作品兜底：下钻候选名（里层优先）→ 分享标题，kind 按主形态 + 课程/漫画/关键词修正
  let kind = 'other'
  let confidence: number = WORK_CONFIDENCE.structural
  if (hasLooseEpisodeFamily) kind = 'tv'
  else if (stats.video > 0) kind = stats.seasonMarked > 0 || stats.episodeMarked > 0 ? 'tv' : 'movie'
  else if (stats.audio > 0) kind = 'music'
  else if (stats.ebook > 0) kind = 'book'
  else if (stats.software > 0) kind = 'software'
  else if (stats.image > 0) {
    const strongMarker = COMIC_STRONG_MARKER.test(effName)
    kind = strongMarker || isComicTree(effName, stats) ? 'comic' : 'other'
    // 有标记词的漫画强证据；纯散图占比是弱启发（阈值之上但不给满）
    confidence = strongMarker ? WORK_CONFIDENCE.structural : isComicTree(effName, stats) ? WORK_CONFIDENCE.comicScatter : WORK_CONFIDENCE.noSignal
  }
  if (kind === 'movie' && stats.courseMarked > 0) {
    kind = 'course'
    confidence = WORK_CONFIDENCE.courseMarked
  }
  if (kind === 'other') {
    // 首层子项名并入证据：压缩包小说/漫画树的标记词（作者：/小说/漫画…）常在子目录名上，
    // 根名/下钻名覆盖不到（限前 10 个防超长标题噪声）
    const childNames = (eff.children ?? [])
      .slice(0, 10)
      .map((c) => String(c.name ?? ''))
      .join(' ')
    const blob = `${effName} ${rootName} ${shareTitle} ${childNames}`
    const kw = kindByKeywords(blob)
    kind = kw?.kind ?? 'other'
    confidence = kw?.confidence ?? WORK_CONFIDENCE.noSignal
  }
  // 2026-12-12：松散分集文件族的树根才是剧名真源（分享标题常是直播名/采集名，
  // 桥段如「斗罗大陆之燃魂战」≠ 树根「D 斗罗大陆2」；此处用树根覆盖，并剥掉 D:/片源标记前缀）
  let title0 = ''
  if (hasLooseEpisodeFamily) {
    const treeTitle = stripNoise(effName)
      .replace(/^[A-Za-z]\s+(?=[\p{Script=Han}])/u, '')
      .trim()
    if (treeTitle) title0 = treeTitle
  }
  // 2026-12-04 E3：单作品兜底也纳入 shareTitle 参照（此前漏传，D斗🍍 在此分支胜出）
  title0 = title0 || pickTitleCandidateWithRef([...nameCandidates, shareTitle], shareTitle)
  if (!title0) {
    for (const cand of nameCandidates) {
      const cleaned = stripNoise(cand)
      if (cleaned.length >= 2) {
        title0 = cleaned
        break
      }
    }
  }
  title0 = title0 || stripNoise(shareTitle) || rootName.trim() || String(shareTitle ?? '')
  if (!title0) return []
  const size = sumSize(eff)
  const hasSeason = seasonNumber != null && (kind === 'tv' || rootSeason != null || effSeason != null)
  // 带季标的单作品：标题规整为「剧名 第N季」（剥裸季标，与 pack 路径产出同构）
  let title = title0
  if (hasSeason && seasonNumber != null) {
    const stripped = title0
      .replace(/第\s*[0-9一二三四五六七八九十两]+\s*季/gi, ' ')
      .replace(/(?:^|\s)s\d{1,2}(?![a-z0-9])/gi, ' ')
      .replace(/\d{1,2}\s*季/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    if (stripped.length >= 2) title = stripped
    title = `${title} 第${seasonNumber}季`
  }
  return [
    {
      title,
      kind,
      confidence,
      seasonNumber: hasSeason ? seasonNumber : null,
      seasons: hasSeason ? `S${String(seasonNumber).padStart(2, '0')}` : null,
      episodes: kind === 'tv' ? countEpisodes(eff) : null,
      evidence: rootName.slice(0, 300),
      sizeHint: size != null && size > 0 ? humanSize(size) : null
    }
  ]
}
