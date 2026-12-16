/**
 * 代码审查状态机——审查结论 JSON → aiReviewStatus
 *
 * 自 AiReviewService 抽出（2026-09-15 代码审查化）：AI/代码双引擎与爬取管线共用。
 * 阈值与优先级保持不变：违法 > 误匹配 > 待人工 > 通过。
 */
export const TH_LEGAL_OFFLINE = 0.85 // 高置信违法 → offline_illegal（apply 时下架）
export const TH_UNBIND = 0.85 // 高置信误匹配 → unbound（仅标记；审查永不写 tmdbMeta）

export function mapStatus(r: Record<string, any>, manualMatch: boolean): string {
  if (r.legal === 'illegal' && r.legalConfidence >= TH_LEGAL_OFFLINE) return 'offline_illegal'
  if (r.match === 'mismatch' && r.matchConfidence >= TH_UNBIND && !manualMatch) return 'unbound'
  if (r.match === 'mismatch' || r.match === 'uncertain' || r.legal === 'suspicious') return 'suspicious'
  return 'passed'
}
