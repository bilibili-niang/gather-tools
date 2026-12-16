import { Table, Column, DataType, Model, PrimaryKey } from 'sequelize-typescript'
import { v4 as uuidv4 } from 'uuid'

export interface AppLogAttributes {
  id: string
  level: string
  category: string
  message: string
  context: any
  createdAt: Date
}

/**
 * 应用日志表（全级别日志的数据库副本）
 *
 * - 由 log4js 自定义 DB appender 异步批量写入（内存队列 + 定时 flush）
 * - level 记录日志级别（trace/debug/info/warn/error/fatal）
 * - category 从 message 首个 [xxx] 模块前缀提取，无前缀时记录 logger category
 * - 文件日志（src/logs/）保留双写作为启动期 / DB 故障期兜底
 * - 表大小超过阈值由 dataClean 定时任务/workflow dataCleanAppLog 节点分批清理（2026-12-04 口径统一：默认 >40MB 清至 15MB）
 */
@Table({
  tableName: 'app_log',
  timestamps: false,
  indexes: [
    { fields: ['level', 'createdAt'], name: 'idx_app_log_level_createdAt' },
    { fields: ['category', 'createdAt'], name: 'idx_app_log_category_createdAt' },
    { fields: ['createdAt'], name: 'idx_app_log_createdAt' }
  ]
})
export default class AppLog extends Model<AppLogAttributes> implements AppLogAttributes {
  @PrimaryKey
  @Column({
    type: DataType.CHAR(32),
    primaryKey: true,
    allowNull: false,
    defaultValue: () => uuidv4().replace(/-/g, '')
  })
  declare id: string

  @Column({ type: DataType.STRING(10), allowNull: false })
  declare level: string

  @Column({ type: DataType.STRING(20), allowNull: false })
  declare category: string

  @Column({ type: DataType.TEXT, allowNull: false })
  declare message: string

  @Column({ type: DataType.JSON, allowNull: true })
  declare context: any

  @Column({ type: DataType.DATE, allowNull: false, defaultValue: DataType.NOW })
  declare createdAt: Date
}
