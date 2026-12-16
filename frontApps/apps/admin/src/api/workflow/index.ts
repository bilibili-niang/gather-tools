/**
 * Workflow 编排 API 客户端（2026-10-19 LLM 编排工作流平台）
 * 后端契约：.docs/10-19/LLM编排工作流低代码平台需求.md §6
 */
import request from "@/api/request";
import { bridgeT, reqResolve } from "@pkg/utils";
import type { ResponseChain } from "@pkg/utils";
import type { PaginationData } from "@/api/request";

// ============ 类型定义 ============

export interface WorkflowNodeConfig {
  id: string;
  type: string;
  name?: string;
  position: { x: number; y: number };
  config: Record<string, any>;
}

export interface WorkflowEdgeConfig {
  id: string;
  source: string;
  target: string;
  /** 条件节点双出口：'true' | 'false' */
  sourceHandle?: string | null;
}

export interface WorkflowDefinitionRow {
  id: number;
  name: string;
  description: string;
  nodes: WorkflowNodeConfig[];
  edges: WorkflowEdgeConfig[];
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowRunRow {
  id: number;
  definitionId: number;
  definitionName: string;
  input: Record<string, any> | null;
  status: "running" | "success" | "failed" | "cancelled";
  error: string | null;
  totalDurationMs: number | null;
  triggeredBy: string;
  createdAt: string;
  endedAt: string | null;
}

export interface WorkflowRunStepRow {
  id: number;
  runId: number;
  nodeId: string;
  nodeType: string;
  nodeName: string;
  status: "running" | "success" | "error" | "skipped";
  input: Record<string, any> | null;
  output: Record<string, any> | null;
  error: string | null;
  usage: Record<string, any> | null;
  durationMs: number | null;
  startedAt: string;
  endedAt: string | null;
}

export interface WorkflowRunDetail extends WorkflowRunRow {
  definitionSnapshot: { nodes: WorkflowNodeConfig[]; edges: WorkflowEdgeConfig[] };
  steps: WorkflowRunStepRow[];
  /** 步骤日志已归档（主表仅保留 14 天） */
  stepsArchived?: boolean;
}

export interface ConfigField {
  key: string;
  label: string;
  type: "text" | "textarea" | "select" | "number" | "boolean" | "code";
  required?: boolean;
  defaultValue?: string | number | boolean;
  placeholder?: string;
  help?: string;
  options?: Array<{ label: string; value: string }>;
  showIf?: { key: string; value: string | number | boolean };
}

export interface NodeTypeDescriptor {
  type: string;
  name: string;
  icon: string;
  group: "flow" | "data" | "business";
  outputHint: string;
  configSchema: ConfigField[];
}

export interface EmailTemplateRow {
  id: number;
  name: string;
  subjectTpl: string;
  bodyTpl: string;
  variables: Array<{ name: string; description?: string }>;
  source: "ai" | "manual";
  sourceRunId: number | null;
  createdAt: string;
  updatedAt: string;
}

// ============ 接口 ============

export const getWorkflowNodeTypes = (): Promise<ResponseChain<NodeTypeDescriptor[]> | null> =>
  reqResolve(request.get("/api/workflow/node-types")).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.workflow.nodeTypesFail', "获取节点类型失败"),
  })

export const listWorkflowDefinitions = (params: {
  current: number;
  size: number;
  keyword?: string;
}): Promise<ResponseChain<PaginationData<WorkflowDefinitionRow>> | null> =>
  reqResolve(request.get("/api/workflow/list", { params })).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.workflow.listFail', "获取工作流列表失败"),
  })

export const createWorkflow = (payload: {
  name: string;
  description?: string;
  nodes: WorkflowNodeConfig[];
  edges: WorkflowEdgeConfig[];
}): Promise<ResponseChain<WorkflowDefinitionRow> | null> =>
  reqResolve(request.post("/api/workflow/create", payload)).reqToast({
    successMsg: bridgeT('api.workflow.created', "工作流已创建"),
    errorMsg: bridgeT('api.workflow.createFail', "创建工作流失败"),
  });

export const updateWorkflow = (payload: {
  id: number;
  name: string;
  description?: string;
  nodes: WorkflowNodeConfig[];
  edges: WorkflowEdgeConfig[];
}): Promise<ResponseChain<WorkflowDefinitionRow> | null> =>
  reqResolve(request.post("/api/workflow/update", payload)).reqToast({
    successMsg: bridgeT('api.workflow.saved', "工作流已保存"),
    errorMsg: bridgeT('api.workflow.saveFail', "保存工作流失败"),
  });

export const deleteWorkflow = (id: number): Promise<ResponseChain<null> | null> =>
  reqResolve(request.post("/api/workflow/delete", { id })).reqToast({
    successMsg: bridgeT('api.workflow.deleted', "工作流已删除"),
    errorMsg: bridgeT('api.workflow.deleteFail', "删除工作流失败"),
  })

export const getWorkflowDetail = (id: number): Promise<ResponseChain<WorkflowDefinitionRow> | null> =>
  reqResolve(request.get("/api/workflow/detail", { params: { id } })).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.workflow.detailFail', "获取工作流详情失败"),
  })

export const runWorkflow = (
  definitionId: number,
  input: Record<string, any>
): Promise<ResponseChain<{ runId: number }> | null> =>
  reqResolve(request.post("/api/workflow/run", { definitionId, input })).reqToast({
    successMsg: bridgeT('api.workflow.runTriggered', "已触发运行"),
    errorMsg: bridgeT('api.workflow.runTriggerFail', "触发运行失败"),
  });

export const listWorkflowRuns = (params: {
  current: number;
  size: number;
  definitionId?: number;
  status?: string;
}): Promise<ResponseChain<PaginationData<WorkflowRunRow>> | null> =>
  reqResolve(request.get("/api/workflow/run/list", { params })).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.workflow.runsFail', "获取运行列表失败"),
  })

export const getWorkflowRunDetail = (runId: number): Promise<ResponseChain<WorkflowRunDetail> | null> =>
  reqResolve(request.get("/api/workflow/run/detail", { params: { runId } })).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.workflow.runDetailFail', "获取运行详情失败"),
  })

export const cancelWorkflowRun = (id: number): Promise<ResponseChain<{ cancelled: boolean }> | null> =>
  reqResolve(request.post("/api/workflow/run/cancel", { id })).reqToast({
    successMsg: bridgeT('api.workflow.runCancelled', "已取消运行"),
    errorMsg: bridgeT('api.workflow.runCancelFail', "取消运行失败"),
  })

/** 批量真删除运行记录（含步骤日志；运行中的由后端跳过）。数量提示由调用方按返回值弹（report 页同模式） */
export const batchDeleteWorkflowRuns = (
  ids: number[]
): Promise<ResponseChain<{ deleted: number; stepsDeleted: number; skippedRunning: number }> | null> =>
  reqResolve(request.post("/api/workflow/run/batch-delete", { ids })).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.workflow.runDeleteFail', "删除运行记录失败"),
  })

// ============ 邮件模板（S8） ============

export const listEmailTemplates = (params: {
  current: number;
  size: number;
}): Promise<ResponseChain<PaginationData<EmailTemplateRow>> | null> =>
  reqResolve(request.get("/api/workflow/template/list", { params })).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.workflow.templateListFail', "获取邮件模板列表失败"),
  })

/** 表单弹窗专用（useCrud 场景）：不挂 reqToast——失败 reject 冒泡由 useCrud 统一弹错（弹窗保持打开），
 * 成功提示由调用方 envelope.msg 承担，避免 api 层与 useCrud 内置提示双弹 */
export const createEmailTemplateSilent = (payload: {
  name: string;
  subjectTpl: string;
  bodyTpl: string;
  variables: Array<{ name: string; description?: string }>;
  source?: "ai" | "manual";
}): Promise<ResponseChain<EmailTemplateRow>> =>
  reqResolve(request.post("/api/workflow/template/create", payload));

export const updateEmailTemplateSilent = (payload: {
  id: number;
  name: string;
  subjectTpl: string;
  bodyTpl: string;
  variables: Array<{ name: string; description?: string }>;
  source?: "ai" | "manual";
}): Promise<ResponseChain<EmailTemplateRow>> =>
  reqResolve(request.post("/api/workflow/template/update", payload));

export const deleteEmailTemplate = (id: number): Promise<ResponseChain<null> | null> =>
  reqResolve(request.post("/api/workflow/template/delete", { id })).reqToast({
    successMsg: bridgeT('api.workflow.templateDeleted', "模板已删除"),
    errorMsg: bridgeT('api.workflow.templateDeleteFail', "删除邮件模板失败"),
  })
