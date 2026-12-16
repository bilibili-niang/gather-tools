import { Table, Column, DataType, Model, PrimaryKey } from 'sequelize-typescript'
import { v4 as uuidv4 } from 'uuid'

export interface CronLogAttributes {
  id: string
  jobId: string
  jobName: string | null
  jobType: string | null
  triggerType: string | null
  status: string | null
  message: string | null
  errorMessage: string | null
  result: any
  duration: number | null
  startedAt: Date | null
  finishedAt: Date | null
  createdAt: Date
}

/**
 * 定时任务执行日志表
 *
 * 来源：.docs/08-26/定时任务系统需求实现文档.md §4.2
 */
@Table({
  tableName: 'cron_log',
  timestamps: false,
  indexes: [
    { fields: ['jobId'], name: 'idx_cron_log_jobId' },
    { fields: ['status'], name: 'idx_cron_log_status' },
    { fields: ['createdAt'], name: 'idx_cron_log_createdAt' }
  ]
})
export default class CronLog extends Model<CronLogAttributes> implements CronLogAttributes {
  @PrimaryKey
  @Column({
    type: DataType.CHAR(32),
    primaryKey: true,
    allowNull: false,
    defaultValue: () => uuidv4().replace(/-/g, '')
  })
  declare id: string

  @Column({ type: DataType.CHAR(32), allowNull: false })
  declare jobId: string

  @Column({ type: DataType.STRING(100), allowNull: true })
  declare jobName: string | null

  @Column({ type: DataType.STRING(50), allowNull: true })
  declare jobType: string | null

  @Column({ type: DataType.STRING(20), allowNull: true })
  declare triggerType: string | null

  @Column({ type: DataType.STRING(20), allowNull: true })
  declare status: string | null

  @Column({ type: DataType.TEXT, allowNull: true })
  declare message: string | null

  @Column({ type: DataType.TEXT, allowNull: true })
  declare errorMessage: string | null

  @Column({ type: DataType.JSON, allowNull: true })
  declare result: any

  @Column({ type: DataType.INTEGER, allowNull: true })
  declare duration: number | null

  @Column({ type: DataType.DATE, allowNull: true })
  declare startedAt: Date | null

  @Column({ type: DataType.DATE, allowNull: true })
  declare finishedAt: Date | null

  @Column({ type: DataType.DATE, allowNull: false, defaultValue: DataType.NOW })
  declare createdAt: Date
}
