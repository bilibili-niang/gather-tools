import { Table, Column, DataType, Model, PrimaryKey } from 'sequelize-typescript'
import { v4 as uuidv4 } from 'uuid'

export interface CronJobAttributes {
  id: string
  name: string
  type: string
  description: string | null
  schedule: string | null
  scheduleType: string
  intervalValue: number | null
  intervalUnit: string | null
  randomDelayMin: number
  randomDelayMax: number
  config: any
  enabled: boolean
  status: string
  lastRunAt: Date | null
  lastRunStatus: string | null
  lastRunMessage: string | null
  nextRunAt: Date | null
  runCount: number
  successCount: number
  failCount: number
  createdBy: string | null
  createdAt: Date
  updatedAt: Date
  deletedAt: Date | null
}

/**
 * 定时任务定义表
 *
 * 来源：.docs/08-26/定时任务系统需求实现文档.md §4.1
 */
@Table({
  tableName: 'cron_job',
  paranoid: true,
  timestamps: true,
  indexes: [
    { fields: ['type'], name: 'idx_cron_job_type' },
    { fields: ['enabled'], name: 'idx_cron_job_enabled' },
    { fields: ['status'], name: 'idx_cron_job_status' },
    { fields: ['nextRunAt'], name: 'idx_cron_job_nextRunAt' }
  ]
})
export default class CronJob extends Model<CronJobAttributes> implements CronJobAttributes {
  @PrimaryKey
  @Column({
    type: DataType.CHAR(32),
    primaryKey: true,
    allowNull: false,
    defaultValue: () => uuidv4().replace(/-/g, '')
  })
  declare id: string

  @Column({ type: DataType.STRING(100), allowNull: false })
  declare name: string

  @Column({ type: DataType.STRING(50), allowNull: false })
  declare type: string

  @Column({ type: DataType.TEXT, allowNull: true })
  declare description: string | null

  @Column({ type: DataType.STRING(100), allowNull: true })
  declare schedule: string | null

  @Column({ type: DataType.STRING(20), allowNull: false, defaultValue: 'cron' })
  declare scheduleType: string

  @Column({ type: DataType.INTEGER, allowNull: true })
  declare intervalValue: number | null

  @Column({ type: DataType.STRING(10), allowNull: true })
  declare intervalUnit: string | null

  @Column({ type: DataType.INTEGER, allowNull: false, defaultValue: 0 })
  declare randomDelayMin: number

  @Column({ type: DataType.INTEGER, allowNull: false, defaultValue: 0 })
  declare randomDelayMax: number

  @Column({ type: DataType.JSON, allowNull: true })
  declare config: any

  @Column({ type: DataType.BOOLEAN, allowNull: false, defaultValue: true })
  declare enabled: boolean

  @Column({ type: DataType.STRING(20), allowNull: false, defaultValue: 'idle' })
  declare status: string

  @Column({ type: DataType.DATE, allowNull: true })
  declare lastRunAt: Date | null

  @Column({ type: DataType.STRING(20), allowNull: true })
  declare lastRunStatus: string | null

  @Column({ type: DataType.TEXT, allowNull: true })
  declare lastRunMessage: string | null

  @Column({ type: DataType.DATE, allowNull: true })
  declare nextRunAt: Date | null

  @Column({ type: DataType.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 })
  declare runCount: number

  @Column({ type: DataType.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 })
  declare successCount: number

  @Column({ type: DataType.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 })
  declare failCount: number

  @Column({ type: DataType.CHAR(32), allowNull: true })
  declare createdBy: string | null

  declare createdAt: Date
  declare updatedAt: Date
  declare deletedAt: Date | null
}
