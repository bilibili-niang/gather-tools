/**
 * UserPlayHistory - 用户视频播放记录（2026-10-15，B 站式继续观看）
 *
 * 粒度：userId × shareId × fid（同视频一条，反复观看 upsert 刷新进度与 updatedAt）。
 * 写入只发生在播放器上报（登录用户），C 端访客不记录。
 * 唯一键防重 + userId 维度列表索引（历史页主查询：WHERE userId ORDER BY updatedAt DESC）。
 * 软删不启用：删除即硬删（单条/清空），过期清理交给 dataClean（如需）。
 */
import { Column, CreatedAt, DataType, Model, Table, UpdatedAt } from 'sequelize-typescript'
import { v4 as uuidv4 } from 'uuid'

@Table({
  tableName: 'userPlayHistory',
  timestamps: true,
  paranoid: false,
  indexes: [
    { fields: ['userId', 'updatedAt'], name: 'idx_user_play_history_user_updated' },
    { unique: true, fields: ['userId', 'shareId', 'fid'], name: 'uk_user_play_history_video' }
  ]
})
export default class UserPlayHistory extends Model<UserPlayHistory> {
  @Column({
    type: DataType.CHAR(32),
    primaryKey: true,
    allowNull: false,
    defaultValue: () => uuidv4().replace(/-/g, '')
  })
  declare id: string

  @Column({ type: DataType.CHAR(32), allowNull: false, comment: '用户 id（user.id）' })
  declare userId: string

  @Column({ type: DataType.CHAR(32), allowNull: false, comment: '资源 id（share.id）' })
  declare shareId: string

  @Column({ type: DataType.CHAR(32), allowNull: false, comment: '视频文件树节点 fid' })
  declare fid: string

  @Column({ type: DataType.STRING(255), comment: '作品标题（上报时冗余，历史页免 join）' })
  declare videoTitle: string

  @Column({ type: DataType.STRING(255), comment: '文件名（季/集标识）' })
  declare fileName: string

  @Column({ type: DataType.STRING(255), allowNull: true, comment: '海报路径（TMDB 相对路径或完整 URL，前端拼代理）' })
  declare posterPath: string | null

  @Column({ type: DataType.STRING(32), comment: '网盘平台（QUARK…）' })
  declare platform: string

  /** 视频总时长（秒；play-url 返回 + video.duration 校准） */
  @Column({ type: DataType.INTEGER, allowNull: true, comment: '视频总时长（秒）' })
  declare duration: number | null

  /** 已观看秒数（心跳上报；seek 恢复依据） */
  @Column({ type: DataType.INTEGER, defaultValue: 0, comment: '已观看秒数' })
  declare position: number

  @CreatedAt
  declare createdAt: Date

  @UpdatedAt
  declare updatedAt: Date
}
