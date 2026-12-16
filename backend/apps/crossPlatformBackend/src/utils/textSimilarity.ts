/**
 * 文本相似度纯函数（中文无分词场景）
 *
 * 2026-11-19 审查 P3 收敛：此前 bigrams + 相似度公式在
 * PanCrawl/search/titleMatcher.ts（dice）与
 * Workflow/nodes/marketEventAnalysis.ts（jaccard × 2 处内联）三处重复实现，
 * 现统一收敛到本模块——公式口径单源，阈值语义由调用方自定。
 *
 * bigram：长度 2 的字符滑动窗口集合（"黄金行情" → {黄金, 金行, 行情}），
 * 空白字符先剥离（标题排版噪声）。
 */

/** 字符串的 bigram 集合（长度 <2 时返回空集合） */
export function bigrams(s: string): Set<string> {
  const t = String(s).replace(/\s+/g, '')
  const set = new Set<string>()
  for (let i = 0; i < t.length - 1; i++) set.add(t.slice(i, i + 2))
  return set
}

/**
 * bigram Jaccard 相似度 ∈ [0,1]：|A∩B| / |A∪B|。
 * 双方均无 bigram（单字符串）时返回 0（无重叠证据，不判相似）。
 * 市场事件演化合并（T1-7）用 ≥0.5 判「跟进报道」。
 */
export function jaccard(a: string, b: string): number {
  const A = bigrams(a)
  const B = bigrams(b)
  if (A.size + B.size === 0) return 0
  let inter = 0
  for (const g of A) if (B.has(g)) inter++
  return inter / (A.size + B.size - inter)
}

/**
 * bigram Dice 相似度 ∈ [0,1]：2|A∩B| / (|A|+|B|)。
 * 与 Jaccard 的差异：Dice 对部分重叠更宽容（交集权重翻倍），
 * 标题匹配（PanCrawl titleMatcher）选 Dice 因为中文标题短、bigram 集小，
 * Jaccard 分母含并集对短串过严。
 * 单字符退化口径：完全相等=1，否则 0（与原 titleMatcher 实现一致）。
 */
export function dice(a: string, b: string): number {
  if (a.length < 2 || b.length < 2) return a === b ? 1 : 0
  const A = bigrams(a)
  const B = bigrams(b)
  let inter = 0
  for (const g of A) if (B.has(g)) inter++
  return (2 * inter) / (A.size + B.size)
}

/**
 * 两组标题是否「存在任一对相似」（any-pair 短路）。
 * 事件交叉存疑（T2-11）与演化合并（T1-7）都只关心「有没有一对命中」，无需逐对分数。
 */
export function anyTitleSimilar(aTitles: string[], bTitles: string[], threshold = 0.5): boolean {
  return aTitles.some(x => bTitles.some(y => jaccard(x, y) >= threshold))
}
