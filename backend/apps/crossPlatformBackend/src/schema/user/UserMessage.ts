import { Column, CreatedAt, DataType, Model, Table, UpdatedAt } from 'sequelize-typescript'
import { v4 as uuidv4 } from 'uuid'

/**
 * 用户消息（0925 消息盒子）：后台异步任务（链接检测 / TMDB 匹配 / 提码找回 / 文件树刷新）
 * 的开始与结束事件落库，前端铃铛拉取 + WS 实时增补；进度明细不落库（走 WS 一次性消费）。
 * 接收者为任务触发人（userId 必填）——消息语义是「你的任务」的回执，不做全员广播；
 * 软删不启用：过期数据由 dataClean 任务按保留天数硬删。
 */
@Table({
  tableName: 'userMessage',
  timestamps: true,
  paranoid: false,
  indexes: [
    // 列表/未读数主查询路径：WHERE userId(=? ) AND status(=0) ORDER BY createdAt DESC
    { fields: ['userId', 'status', 'createdAt'], name: 'idx_user_message_user_status_created' }
  ]
})
export default class UserMessage extends Model<UserMessage> {
  @Column({
    type: DataType.CHAR(32),
    primaryKey: true,
    allowNull: false,
    defaultValue: () => uuidv4().replace(/-/g, '')
  })
  declare id: string

  @Column({ type: DataType.CHAR(32), allowNull: false, comment: '接收用户 id（任务触发人）' })
  declare userId: string

  @Column({ type: DataType.STRING(32), comment: '任务类型：link-check / tmdb-enrich / file-tree-refresh' })
  declare type: string

  @Column({ type: DataType.STRING(16), defaultValue: 'info', comment: '级别：info / success / warning / error' })
  declare level: string

  @Column({ type: DataType.STRING(191), comment: '标题（一句话结论）' })
  declare title: string

  @Column({ type: DataType.STRING(1000), comment: '详情（汇总计数等）' })
  declare content: string | null

  @Column({ type: DataType.STRING(64), comment: '关联任务 jobId（可空）' })
  declare jobId: string | null

  @Column({ type: DataType.TINYINT, defaultValue: 0, comment: '0=未读 1=已读' })
  declare status: number

  @Column({ type: DataType.DATE, comment: '阅读时间' })
  declare readAt: Date | null

  @CreatedAt
  declare createdAt: Date

  @UpdatedAt
  declare updatedAt: Date
}
