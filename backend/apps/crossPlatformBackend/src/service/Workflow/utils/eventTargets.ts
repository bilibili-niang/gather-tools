/**
 * 事件 targets → 6 位代码提取（行级快照口径，2026-11-16 审查修复 #1）
 *
 * 此前 marketEventAnalysis / marketNewsBatchAnalysis 两节点把「本轮全部 impacts 的
 * codes 并集」写进每一行 targetsSnapshot——跨事件污染：债券事件的快照含科技 ETF，
 * 连带 hitLevel 后验回填、自选页事件回顾反查、异动邮件事件解释全链错位
 * （DB 实锤 id=1676 targets=[511260,512890] vs snapshot=[512890,513100,588000]）。
 * 修复后按行提取：每行 snapshot 只含自己 targets 里出现的代码。
 * 纯函数零依赖（.temp 存量回填脚本经相对路径复用，保证口径单源）。
 */

/** 从 LLM targets 文本数组提取去重后的 6 位代码（非数组/无代码 → []） */
export const extractTargetCodes = (targets: unknown): string[] => {
  const codes = new Set<string>()
  if (!Array.isArray(targets)) return []
  for (const t of targets) {
    for (const c of String(t).match(/\d{6}/g) ?? []) codes.add(c)
  }
  return [...codes]
}
