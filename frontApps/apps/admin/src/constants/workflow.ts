/**
 * Workflow 常量（2026-10-19 LLM 编排工作流平台）
 *
 * 2026-11-04 契约治理（C02）：RUN_STATUS / STEP_STATUS 运行态真源迁入 @zandian/contracts
 * （前后端共享契约包，与后端 config/workflowEnums.ts 同源），re-export 导出供新增消费方
 * 使用；下方 META 为展示文案映射（前端职责）留在此处。
 */
export { RUN_STATUS, STEP_STATUS } from '@zandian/contracts'
export type { RunStatus, StepStatus } from '@zandian/contracts'

export const RUN_STATUS_META: Record<string, { label: string; color: string }> = {
  running: { label: "运行中", color: "processing" },
  success: { label: "成功", color: "success" },
  failed: { label: "失败", color: "error" },
  cancelled: { label: "已取消", color: "default" }
};

export const STEP_STATUS_META: Record<string, { label: string; color: string }> = {
  running: { label: "执行中", color: "processing" },
  success: { label: "成功", color: "success" },
  error: { label: "错误", color: "error" },
  skipped: { label: "跳过", color: "default" }
};

/** WS 事件（workflow:run:<runId>） payload，真源在 @zandian/contracts（2026-11-18 收敛） */
export type { WorkflowWsEvent } from '@zandian/contracts'
