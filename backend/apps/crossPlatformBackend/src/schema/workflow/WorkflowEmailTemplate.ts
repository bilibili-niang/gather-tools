/**
 * WorkflowEmailTemplate - 邮件模板（2026-10-19，P3 邮件模板库）
 * AI 生成/人工编写的邮件 HTML 资产；占位符 {{name}} 与画布变量同一套插值器（utils/template.ts）。
 * 需求：.docs/10-19/LLM编排工作流低代码平台需求.md §7
 */
import { AutoIncrement, Column, CreatedAt, DataType, Model, PrimaryKey, Table, UpdatedAt } from 'sequelize-typescript'
import type { MailTemplateSource } from '@/config/workflowEnums'

export interface TemplateVariable {
  name: string
  description?: string
}

@Table({
  tableName: 'workflow_email_template',
  timestamps: true,
  indexes: [{ fields: ['source', 'createdAt'], name: 'idx_tpl_source' }]
})
export default class WorkflowEmailTemplate extends Model<WorkflowEmailTemplate> {
  @AutoIncrement
  @PrimaryKey
  @Column(DataType.INTEGER)
  declare id: number

  @Column({ type: DataType.STRING(100), allowNull: false })
  declare name: string

  @Column({ type: DataType.STRING(300), allowNull: false })
  declare subjectTpl: string

  @Column({ type: DataType.TEXT('medium'), allowNull: false })
  declare bodyTpl: string

  @Column({ type: DataType.JSON, allowNull: false })
  declare variables: TemplateVariable[]

  @Column({ type: DataType.STRING(10), allowNull: false })
  declare source: MailTemplateSource

  /** ai 来源时关联生成它的 run */
  @Column({ type: DataType.INTEGER, allowNull: true })
  declare sourceRunId: number | null

  @CreatedAt
  declare createdAt: Date

  @UpdatedAt
  declare updatedAt: Date
}
