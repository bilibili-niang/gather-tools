/**
 * workflow 域公共小工具（2026-11-03 抽离）
 * fmtMs 原先在 runs / run-detail / RunStepTimeline / WorkflowRunModal / WorkflowRunsModal
 * 各有一份本地实现 + list 页一处内联三元，共 6 处重复，收敛为单一实现。
 */

/** 毫秒 → 人读耗时：空值显示 "-"；<1000 原样 ms；否则保留 1 位小数的秒 */
export const fmtMs = (ms: number | null | undefined) =>
  ms === null || ms === undefined ? "-" : ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
