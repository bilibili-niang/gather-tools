import { Table, Column, DataType, Model, PrimaryKey } from 'sequelize-typescript'
import { v4 as uuidv4 } from 'uuid'

export interface CronConfigAttributes {
  id: string
  configKey: string
  configValue: string | null
  description: string | null
  createdAt: Date
  updatedAt: Date
}

/**
 * 定时任务系统配置表（key-value，值为 JSON 字符串）
 *
 * 来源：.docs/08-26/定时任务系统需求实现文档.md §4.3
 * 注意：
 * - 列名用 configKey/configValue（key/value 是 SQL 保留字/易冲突）
 * - 唯一约束走命名索引，不用 @Unique 列约束（sync alter 模式下 unnamed unique 每次启动会堆积重复索引）
 */
@Table({
  tableName: 'cron_config',
  timestamps: true,
  indexes: [
    { fields: ['configKey'], name: 'idx_cron_config_configKey', unique: true }
  ]
})
export default class CronConfig extends Model<CronConfigAttributes> implements CronConfigAttributes {
  @PrimaryKey
  @Column({
    type: DataType.CHAR(32),
    primaryKey: true,
    allowNull: false,
    defaultValue: () => uuidv4().replace(/-/g, '')
  })
  declare id: string

  @Column({ type: DataType.STRING(100), allowNull: false })
  declare configKey: string

  // MEDIUMTEXT：容纳 works 聚合快照（gzip+base64 数 MB 级，TEXT 64KB 不够）；普通 KV 仍 JSON 字符串
  // 2026-10-19：MEDIUMTEXT cast hack 运行时取值 undefined（sequelize6 typings 无该静态），tsx 场景崩——
  // 改 TEXT('medium') 标准写法（同 WorkflowEmailTemplate.bodyTpl）
  @Column({ type: DataType.TEXT('medium'), allowNull: true })
  declare configValue: string | null

  @Column({ type: DataType.TEXT, allowNull: true })
  declare description: string | null

  declare createdAt: Date
  declare updatedAt: Date
}
