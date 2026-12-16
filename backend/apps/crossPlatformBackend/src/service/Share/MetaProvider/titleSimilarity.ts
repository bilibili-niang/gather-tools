/**
 * 标题相似度守卫（2026-12-12，多源自动富化首选命中校验）
 *
 * 编辑距离公式与 hongguoProvider.similarity 同口径（归一化编辑距离）；额外处理
 * 「喜人奇妙夜3」↔ 优酷「喜人奇妙夜 第三季」这类季号写法差异——把季号抽成硬约束：
 * 季号都明确却不同（第三季 vs 第二季）一律否决，避免把第 3 季绑到第 2 季。
 * hongguoProvider 已上线验证，本次不改动，故此处为独立实现。
 *
 * 零依赖纯函数，不引 service 层，避免循环。cleanDisplayTitle 来自 shared（同为纯函数）。
 */
import { cleanDisplayTitle } from '@/service/Share/shared/displayTitle'

/** 归一化编辑距离相似度（0~1，与短剧 PoC 同口径） */
export function editSimilarity(a: string, b: string): number {
  const m = a.length
  const n = b.length
  if (!m || !n) return 0
  if (a === b) return 1
  const prev = new Array<number>(n + 1)
  const cur = new Array<number>(n + 1)
  for (let j = 0; j <= n; j += 1) prev[j] = j
  for (let i = 1; i <= m; i += 1) {
    cur[0] = i
    for (let j = 1; j <= n; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      cur[j] = Math.min(cur[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost)
    }
    for (let j = 0; j <= n; j += 1) prev[j] = cur[j]
  }
  return 1 - prev[n] / Math.max(m, n)
}

/** 中文数字 → 阿拉伯数字（仅用于季号归一） */
const CN_DIGIT_MAP: Record<string, string> = {
  一: '1', 二: '2', 两: '2', 三: '3', 四: '4', 五: '5',
  六: '6', 七: '7', 八: '8', 九: '9', 十: '10'
}
/** 把一段数字串（中文/阿拉伯）归一为阿拉伯数字文本 */
const digitsToArabic = (s: string): string =>
  s.length === 1 ? (CN_DIGIT_MAP[s] ?? s) : s.replace(/[一二两三四五六七八九十]/g, (d) => CN_DIGIT_MAP[d] ?? d)

export interface TitleIdentity {
  /** 去季号后的主干归一键（用于判定是否同一部作品） */
  base: string
  /** 季号：0=标题未标明季 */
  season: number
}

/**
 * 抽取标题身份：主干 + 季号。规则（覆盖常见写法）：
 * - 显式季标「第三季」「第3季」「Season 2」「S3」→ season
 * - 结尾孤立数字且紧跟汉字（喜人奇妙夜3、庆余年2）→ 视为季号（片名本身含数字如「1917」不受影响：全数字不触发）
 * - 数字在中间或前面（唐人街探案3 亦可，但 3 在结尾统一按季处理）
 */
export function titleIdentity(raw: string): TitleIdentity {
  let s = cleanDisplayTitle(raw)
  let season = 0
  // 显式「第X季/第X部」→ 抽走
  s = s.replace(/第\s*([一二两三四五六七八九十\d]{1,3})\s*[季部]/gu, (_m, d: string) => {
    season = Number(digitsToArabic(String(d))) || season
    return ' '
  })
  // 显式 Season N / Sxx（非 SxxEyy）
  const sm = s.match(/(?:^|[^a-z0-9])season\s*(\d{1,2})(?![a-z0-9])/i)
  if (sm) { season = Number(sm[1]) || season; s = s.replace(sm[0], ' ') }
  // 结尾孤立数字（前面是汉字，如 喜人奇妙夜3）
  const tail = s.match(/^(.*?[\p{Script=Han}])\s*(\d{1,2})\s*$/u)
  if (tail) { season = Number(tail[2]) || season; s = tail[1] }
  const base = s.replace(/[\s·・、,，。.｜|/\\\-—_:：()（）【】\[\]]/gu, '').toLowerCase()
  return { base, season }
}

/** 归一键（兼容旧调用）：主干 + 季号拼接 */
export function titleMatchKey(raw: string): string {
  const { base, season } = titleIdentity(raw)
  return season > 0 ? `${base}${season}季` : base
}

/** 季号是否冲突：双方都明确且不同 → 冲突（拒绝）；任一方未标 → 不冲突 */
function seasonConflict(a: number, b: number): boolean {
  return a > 0 && b > 0 && a !== b
}

/**
 * 两个标题是否判为同一作品。季号冲突一律否决；其余走「主干相等/包含/编辑距离」。
 *
 * @param threshold 编辑距离阈值，默认 0.45（与 hongguo 同口径）
 */
export function isTitleMatch(query: string, candidateTitle: string, threshold = 0.45): boolean {
  const a = cleanDisplayTitle(query)
  const b = cleanDisplayTitle(candidateTitle)
  if (!a || !b) return false
  const ia = titleIdentity(query)
  const ib = titleIdentity(candidateTitle)
  // 季号硬约束：第三季 ≠ 第二季 / 喜人奇妙夜3 ≠ 喜人奇妙夜 第二季
  if (seasonConflict(ia.season, ib.season)) return false
  // 主干相等（去季号后）——最高置信，含「喜人奇妙夜3」↔「喜人奇妙夜 第三季」
  if (ia.base && ia.base === ib.base) return true
  if (editSimilarity(a, b) >= threshold) return true
  // 包含关系且较短主干 ≥2 字，避免单字误命中
  if (ia.base.length >= 2 && ib.base.length >= 2 && (ia.base.includes(ib.base) || ib.base.includes(ia.base))) return true
  return false
}

/** 候选打分：优先季号精确一致 + 主干相等，再退包含/编辑距离。分数越高越该选。 */
export function titleMatchScore(query: string, candidateTitle: string): number {
  const ia = titleIdentity(query)
  const ib = titleIdentity(candidateTitle)
  if (ia.base !== ib.base || seasonConflict(ia.season, ib.season)) return -1
  let score = 0
  if (ia.base === ib.base) score += 100
  // 季号一致优先：都明确且相同 +50；query 未标季（0）时不加分，让无季标题排在明确匹配之后
  if (ia.season > 0 && ia.season === ib.season) score += 50
  else if (ia.season === 0 && ib.season === 0) score += 20
  score += editSimilarity(cleanDisplayTitle(query), cleanDisplayTitle(candidateTitle)) * 10
  return score
}

/**
 * 从候选列表挑最佳匹配：先过 isTitleMatch 守卫，再按 titleMatchScore 降序。
 * 解决「搜喜人奇妙夜3时，第一季(编辑距离0.83)排在第三季(0.56)前面」的错配。
 */
export function pickBestTitleMatch<T extends { title: string }>(
  query: string,
  candidates: T[]
): T | null {
  let best: T | null = null
  let bestScore = -1
  for (const c of candidates) {
    if (!isTitleMatch(query, c.title)) continue
    const score = titleMatchScore(query, c.title)
    if (score > bestScore) { best = c; bestScore = score }
  }
  return best
}
