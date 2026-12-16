/**
 * Workflow 节点执行器公共类型（2026-10-19 S2）
 * 设计原则（需求 §13）：节点单一职责、输出恒为 JSON 对象、节点间只通过 vars 传数据、
 * 节点彼此零 import（只依赖本文件接口）；新增节点 = nodes/ 加一个文件 + nodeRegistry 一行。
 */
import type { NodeType } from '@/config/workflowEnums'
import { BusinessError } from '@behind/utils'

/** 节点配置表单字段定义（node-types 接口下发，前端动态渲染——复用 cron configSchema 机制） */
export interface ConfigField {
  key: string
  label: string
  type: 'text' | 'textarea' | 'select' | 'number' | 'boolean' | 'code'
  required?: boolean
  defaultValue?: string | number | boolean
  placeholder?: string
  help?: string
  options?: Array<{ label: string; value: string }>
  /** 仅当指定字段等于指定值时显示（条件分支的 sourceHandle 字段等场景） */
  showIf?: { key: string; value: string | number | boolean }
}

/** 循环体内联子步骤（forEach 节点 config.body；引擎串行执行，画布不出现环） */
export interface InlineStep {
  /** 内部步骤 id（vars 键，循环体内可被后续子步骤引用） */
  id: string
  type: NodeType
  name: string
  config: Record<string, any>
}

export interface NodeRunContext {
  nodeId: string
  nodeName: string
  /** 所属 run（业务节点关联消息明细用，如 notify 的 jobId=wf-run:<runId>） */
  runId?: number
  /** 子工作流嵌套深度（subflow 节点 +1，>3 拒绝执行防环） */
  depth?: number
  config: Record<string, any>
  /** 上游节点输出（key = 画布节点 id）；插值/取值的统一数据面 */
  vars: Record<string, any>
  /** forEach 循环体内注入（body 子步骤的 ctx 上） */
  loop?: { item: any; index: number }
  /** 取消信号：执行器在长耗时操作中自行透传（http/llm） */
  signal: AbortSignal
  /** LLM 流式回调（仅 llm 节点使用；缺省表示非流式调用） */
  onDelta?: (delta: string) => void
  /** forEach 引擎回调：执行内联子步骤（仅 forEach 使用；缺省报配置错误） */
  runSteps?: (steps: InlineStep[], itemVars: { item: any; index: number }) => Promise<Array<Record<string, any>>>
}

export interface NodeExecutor {
  type: NodeType
  /** 物料栏/节点卡片显示名（语义化：一句话职责） */
  name: string
  /** @pkg/ui Icon 组件名 */
  icon: string
  group: 'flow' | 'data' | 'business'
  configSchema: ConfigField[]
  /** 输出形状一句话描述（画布变量下拉的候选提示） */
  outputHint: string
  run(ctx: NodeRunContext): Promise<Record<string, any>>
}

/** 节点级可读错误（message 直出前端节点面板） */
export class NodeRunError extends BusinessError {}

/** 必填配置校验（各执行器 run 首行调用；字段级 required 的统一入口） */
export const requireConfig = (ctx: NodeRunContext, keys: string[]): void => {
  const missing = keys.filter(k => {
    const v = ctx.config[k]
    return v === undefined || v === null || v === ''
  })
  if (missing.length) throw new NodeRunError(`缺少必填配置：${missing.join('、')}`)
}
