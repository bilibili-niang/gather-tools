/**
 * 重启恢复决策（纯函数模块，无任何 IO 依赖——单测直接 import，避免拉起 scheduler 的
 * jobs → service → db 依赖链）
 *
 * 背景（2026-10-10 夜间审计）：startJob 对 interval 型任务一律 now+interval 重算，
 * 部署重启间隔小于任务 interval 时到点被无限顺延（seoPush 等四个 24h 任务停摆 13 天）。
 * init → resumeJob 改为沿用 DB nextRunAt，本模块承载其决策表。
 */

export type ResumeAction = 'timer' | 'catch-up' | 'recalculate'

/**
 * 重启恢复决策：
 *   - nextRunAt 在未来 → 'timer'（按原时刻重建 timer，不重算——interval 不再被重启顺延）
 *   - nextRunAt 已过期 → 'catch-up'（到点撞上停机/重启窗口，立即补跑一次）
 *   - nextRunAt 为空/非法 → 'recalculate'（回落 startJob 按调度规则重算）
 */
export function resolveResumeAction(
  dbNextRunAt: Date | string | null | undefined,
  now: number
): ResumeAction {
  if (dbNextRunAt == null) return 'recalculate'
  const t = new Date(dbNextRunAt as string | Date).getTime()
  if (Number.isNaN(t)) return 'recalculate'
  return t > now ? 'timer' : 'catch-up'
}
