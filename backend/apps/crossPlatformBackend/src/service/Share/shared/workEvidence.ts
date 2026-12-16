/**
 * works 单元证据路径归一（2026-12-07 P1，单一真源）
 *
 * LLM/CodeReview/手动匹配产出的 works 形态不一：新链路带 evidencePaths[]，
 * 老链路只有 evidence 单条字符串。统一在此归一，写条目边时不再各写一套。
 */

/** 证据路径单条上限（防异常输入撑爆 JSON；ItemService 写路径同口径） */
export const MAX_EVIDENCE_PATHS = 20

/**
 * 取 works 单元的证据路径：优先 evidencePaths[]（保序去重、封顶），
 * 兼容旧 evidence 单条字符串。空串/纯空白丢弃。
 */
export function workEvidencePaths(w: { evidence?: unknown; evidencePaths?: unknown } | null | undefined): string[] {
  const out: string[] = []
  const push = (v: unknown) => {
    const s = String(v ?? '').trim()
    if (s && !out.includes(s)) out.push(s)
    return out.length >= MAX_EVIDENCE_PATHS
  }
  if (Array.isArray(w?.evidencePaths)) {
    for (const p of w.evidencePaths) if (push(p)) break
  }
  if (!out.length && w?.evidence != null && String(w.evidence).trim()) push(w.evidence)
  return out
}
