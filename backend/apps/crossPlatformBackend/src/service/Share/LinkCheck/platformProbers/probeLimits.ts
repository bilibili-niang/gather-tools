/**
 * 平台探测器共享约束常量（2026-09-08 收敛：三平台统一，取消平台特例）
 *
 * 2026-09-08 用户决策：树递归深度统一 100（实际递归到底），
 * 真正的限流兜底是 maxEntries + budgetMs（防超大合集分享拖垮爬取批次）。
 * 2026-09-13 用户决策：目录过多不省略直接全量渲染，条目上限放宽到 20000、预算 60s。
 */

/** 树递归深度上限（100 = 递归到底，目录树极少超过 10 层） */
export const PROBE_MAX_DEPTH = 100

/** 全树条目总数上限（超出截断并标 truncated；20000 覆盖超大合集） */
export const PROBE_MAX_ENTRIES = 20000

/** 单链接探测总预算 ms（含全部递归请求；超时截断树并标 truncated） */
export const PROBE_BUDGET_MS = 60000

/** 同一分享内相邻请求间隔 ms（防 429/风控） */
export const PROBE_REQUEST_INTERVAL_MS = 400

/** 目录内分页大小 */
export const PROBE_PAGE_SIZE = 50
