/**
 * WorkflowRunStep - 工作流运行步骤日志（2026-10-19）
 * 一行 = 一个节点的一次执行。input/output 为节点级 I/O 快照（>64KB 截断存储，写入收敛在 serializeStepIo）。
 * WS 事件是观测通道（可丢），本表是事实源（可回放）——前端任何状态都能从本表全量重建。
 */
import { AutoIncrement, Column, CreatedAt, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript'
import type { NodeType, StepStatus } from '@/config/workflowEnums'

/** 单字段截断阈值：超过存摘要标记，完整值以实时 WS 事件为准 */
export const STEP_IO_MAX_BYTES = 64 * 1024

/** 节点 I/O 序列化：超限截断为摘要标记（S1 落地截断，不留到 S3 补——需求 §11 S1 可优化点）
 *
 * 截断时保留顶层标量字段（count/total 等）：大数组节点（metaEnrichList 的 items 常态 7MB+）
 * 必被截断，若连标量一起丢，日报等消费方就拿不到聚合值（2026-11-13 邮件刮削量恒 0 的根因之一）。
 * 前端只是把 output 当 JSON 展示，多几个标量字段是 additive、无破坏。
 */
export const serializeStepIo = (value: unknown): Record<string, any> | null => {
  if (value === undefined) return null
  let json: string
  try {
    json = JSON.stringify(value)
  } catch {
    return { __truncated: true, reason: 'JSON 序列化失败（循环引用或 BigInt）' }
  }
  if (Buffer.byteLength(json, 'utf8') <= STEP_IO_MAX_BYTES) return value as Record<string, any>
  const scalars: Record<string, any> = {}
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [k, v] of Object.entries(value as Record<string, any>)) {
      if (v === null || ['string', 'number', 'boolean'].includes(typeof v)) scalars[k] = v
    }
  }
  return { ...scalars, __truncated: true, bytes: Buffer.byteLength(json, 'utf8'), preview: json.slice(0, 500) }
}

@Table({
  tableName: 'workflow_run_step',
  timestamps: true,
  updatedAt: false,
  indexes: [{ fields: ['runId', 'id'], name: 'idx_step_run' }]
})
export default class WorkflowRunStep extends Model<WorkflowRunStep> {
  @AutoIncrement
  @PrimaryKey
  @Column(DataType.INTEGER)
  declare id: number

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare runId: number

  @Column({ type: DataType.STRING(64), allowNull: false })
  declare nodeId: string

  @Column({ type: DataType.STRING(32), allowNull: false })
  declare nodeType: NodeType

  @Column({ type: DataType.STRING(100), allowNull: false })
  declare nodeName: string

  @Column({ type: DataType.STRING(20), allowNull: false })
  declare status: StepStatus

  @Column({ type: DataType.JSON, allowNull: true })
  declare input: Record<string, any> | null

  @Column({ type: DataType.JSON, allowNull: true })
  declare output: Record<string, any> | null

  @Column({ type: DataType.TEXT, allowNull: true })
  declare error: string | null

  /** LLM token 用量（llm 节点） */
  @Column({ type: DataType.JSON, allowNull: true })
  declare usage: Record<string, any> | null

  @Column({ type: DataType.INTEGER, allowNull: true })
  declare durationMs: number | null

  @CreatedAt
  declare startedAt: Date

  @Column({ type: DataType.DATE, allowNull: true })
  declare endedAt: Date | null
}
