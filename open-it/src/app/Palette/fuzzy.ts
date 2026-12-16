/**
 * 轻量模糊匹配（命令面板/快速切换共用）：按字符顺序子序列命中，
 * 连续命中与起始命中加分；返回分数（null = 不匹配），分数越高越靠前。
 */
export function fuzzyScore(query: string, text: string): number | null {
  if (!query) return 0
  const q = query.toLowerCase()
  const t = text.toLowerCase()
  let score = 0
  let ti = 0
  let streak = 0
  for (const ch of q) {
    const found = t.indexOf(ch, ti)
    if (found === -1) return null
    streak = found === ti ? streak + 2 : 0
    score += 1 + streak + (found === 0 ? 3 : 0)
    ti = found + 1
  }
  return score
}
