/**
 * 管理端「上架」写边界守卫（P0-2，2026-12-03）
 *
 * 背景：`offline_illegal` 违规资源被管理端 restore/setStatus 改回 status=0 重新上架，
 * 且周期审查候选集排除已审行 → 恢复后永不重审（见 .docs/12-02/P0问题修复方案.md §2）。
 * 四处上架写路径统一以本模块做硬拦截：命中违规 → 拒绝（单条抛错 / 批量计入 blocked）。
 *
 * 零依赖纯函数（比照 ./batchRemove 的 partitionSoftDeletable）——单测直连，不连 ORM/网络。
 */

/** AI 审查判定为违规、禁止直接上架的状态字面值（全仓历史字面值，契约无对应枚举） */
export const ILLEGAL_REVIEW_STATUS = 'offline_illegal'

/** 供守卫读取的最小行结构（查库 attributes: ['id','aiReviewStatus']，paranoid:false） */
export interface ReviewStatusRow {
  id: string
  aiReviewStatus?: string | null
}

export interface PartitionResult {
  /** 允许上架的 id（按请求顺序去重，排除违规行） */
  okIds: string[]
  /** 被拦截的违规 id（按请求顺序去重） */
  blockedIds: string[]
}

/**
 * 请求 ids ∩ 违规审查状态 → 可上架 / 被拦截两组。
 *
 * 语义与原逐条循环对齐：
 * - 请求里重复 id 只处理一次（seen 去重）
 * - 查不到的 id（不在 rows 中）归入 okIds——原逻辑无此行时不受守卫影响，
 *   保持向后兼容（不存在行由后续 update/restore 自身决定 affected）
 * - aiReviewStatus === 'offline_illegal'（严格相等，不 trim/不宽松）才拦截；
 *   passed/null/suspicious/failed/content_blocked 等一律放行
 *
 * @param requestIds 请求上架的 id 列表
 * @param rows 查库返回的行（含 id + aiReviewStatus；可含软删行，由调用方 paranoid:false 保证）
 */
export function partitionIllegalForOnline(
  requestIds: string[],
  rows: ReviewStatusRow[]
): PartitionResult {
  const statusById = new Map<string, string | null | undefined>()
  for (const row of rows) {
    statusById.set(String(row.id), row.aiReviewStatus)
  }
  const seen = new Set<string>()
  const okIds: string[] = []
  const blockedIds: string[] = []
  for (const rawId of requestIds) {
    const id = String(rawId)
    if (seen.has(id)) continue
    seen.add(id)
    if (statusById.get(id) === ILLEGAL_REVIEW_STATUS) {
      blockedIds.push(id)
    } else {
      okIds.push(id)
    }
  }
  return { okIds, blockedIds }
}
