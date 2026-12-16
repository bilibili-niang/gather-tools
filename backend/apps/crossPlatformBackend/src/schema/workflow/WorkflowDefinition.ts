/**
 * WorkflowDefinition - LLM 编排工作流定义（2026-10-19）
 * 一行 = 一条工作流。nodes/edges 即 vue-flow 画布数据结构（直存直取，无序列化转换层）。
 * 需求：.docs/10-19/LLM编排工作流低代码平台需求.md §7
 */
import { AutoIncrement, Column, CreatedAt, DataType, Model, PrimaryKey, Table, UpdatedAt } from 'sequelize-typescript'

export interface WorkflowNodeConfig {
  /** 画布节点 id（vue-flow 生成） */
  id: string
  type: string
  /** 画布节点显示名（缺省用 nodeRegistry 的 name） */
  name?: string
  position: { x: number; y: number }
  /** 节点配置，结构由 nodeRegistry 对应类型的 configSchema 约定 */
  config: Record<string, any>
}

export interface WorkflowEdgeConfig {
  id: string
  source: string
  target: string
  /** 条件节点双出口路由：'true' | 'false'；普通边缺省 */
  sourceHandle?: string | null
}

@Table({ tableName: 'workflow_definition', timestamps: true })
export default class WorkflowDefinition extends Model<WorkflowDefinition> {
  @AutoIncrement
  @PrimaryKey
  @Column(DataType.INTEGER)
  declare id: number

  @Column({ type: DataType.STRING(100), allowNull: false })
  declare name: string

  @Column({ type: DataType.STRING(500), allowNull: false, defaultValue: '' })
  declare description: string

  @Column({ type: DataType.JSON, allowNull: false })
  declare nodes: WorkflowNodeConfig[]

  @Column({ type: DataType.JSON, allowNull: false })
  declare edges: WorkflowEdgeConfig[]

  /** 定义级设置：{ onFailureNotifyUserId?: string }——run 失败自动投站内信（v2 自动化） */
  @Column({ type: DataType.JSON, allowNull: true })
  declare settings: Record<string, any> | null

  @Column({ type: DataType.TINYINT, allowNull: false, defaultValue: 1 })
  declare enabled: boolean

  @CreatedAt
  declare createdAt: Date

  @UpdatedAt
  declare updatedAt: Date
}
