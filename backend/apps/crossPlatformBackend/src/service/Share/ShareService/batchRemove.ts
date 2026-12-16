/**
 * 批量软删划分（纯函数，无 ORM/网络依赖，供单测直连）
 *
 * 背景：adminBatchRemove 批量化（2026-10-26 全栈优化整改 A1，需求见
 * .docs/10-26/全栈优化整改需求文档.md §5-A1）——划分口径独立成纯函数，
 * 空数组/重复 id/已软删行/不存在 id 全分支可测（比照 ItemService/admin-helpers.ts 先例）。
 */

/**
 * 请求 ids ∩ 存活行（deletedAt IS NULL）→ toDelete（按请求顺序去重），其余计入 skipped。
 *
 * 与原逐条循环语义逐一对齐：
 * - 活行删一次（重复请求同一 id 只删一次，第二次计 skipped）
 * - 已软删/不存在 id 计 skipped 不报错
 */
export function partitionSoftDeletable(
  requestIds: string[],
  liveIds: string[]
): { toDelete: string[]; skipped: number } {
  const liveSet = new Set(liveIds)
  const seen = new Set<string>()
  const toDelete: string[] = []
  let skipped = 0
  for (const id of requestIds) {
    if (liveSet.has(id) && !seen.has(id)) {
      seen.add(id)
      toDelete.push(id)
    } else {
      skipped += 1
    }
  }
  return { toDelete, skipped }
}
