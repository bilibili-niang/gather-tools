/**
 * WorkflowRun - 工作流运行实例（2026-10-19）
 * definitionName/definitionSnapshot 冗余快照：定义改名/删除后历史 run 仍可完整回看（需求 §7）。
 * 时间口径遵守 2026-10-15 固化规则：DATETIME 存北京墙钟时间，不做 UTC 换算。
 */
import { AutoIncrement, Column, CreatedAt, DataType, Model, PrimaryKey, Table } from 'sequelize-typescript'
import type { RunStatus } from '@/config/workflowEnums'
import type { WorkflowEdgeConfig, WorkflowNodeConfig } from './WorkflowDefinition'

@Table({
  tableName: 'workflow_run',
  timestamps: true,
  updatedAt: false,
  indexes: [{ fields: ['definitionId', 'createdAt'], name: 'idx_run_definition' }]
})
export default class WorkflowRun extends Model<WorkflowRun> {
  @AutoIncrement
  @PrimaryKey
  @Column(DataType.INTEGER)
  declare id: number

  @Column({ type: DataType.INTEGER, allowNull: false })
  declare definitionId: number

  @Column({ type: DataType.STRING(100), allowNull: false })
  declare definitionName: string

  @Column({ type: DataType.JSON, allowNull: false })
  declare definitionSnapshot: { nodes: WorkflowNodeConfig[]; edges: WorkflowEdgeConfig[] }

  @Column({ type: DataType.JSON, allowNull: true })
  declare input: Record<string, any> | null

  @Column({ type: DataType.STRING(20), allowNull: false })
  declare status: RunStatus

  @Column({ type: DataType.TEXT, allowNull: true })
  declare error: string | null

  @Column({ type: DataType.INTEGER, allowNull: true })
  declare totalDurationMs: number | null

  @Column({ type: DataType.STRING(32), allowNull: false, comment: '触发人 userId（uuid 字符串，对齐 user 表主键）' })
  declare triggeredBy: string

  @CreatedAt
  declare createdAt: Date

  @Column({ type: DataType.DATE, allowNull: true })
  declare endedAt: Date | null
}
