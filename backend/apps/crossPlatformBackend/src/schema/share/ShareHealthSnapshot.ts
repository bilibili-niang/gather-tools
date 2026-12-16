import { Table, Column, DataType, Model, PrimaryKey } from 'sequelize-typescript'
import { v4 as uuidv4 } from 'uuid'

export interface ShareHealthSnapshotAttributes {
  id: string
  statDate: string
  metrics: any
  createdAt: Date
}

/**
 * 资源健康度日报快照表（R11）
 *
 * 一天一行，metrics 口径冻结见 .docs/09-10/攒点工具需求开发文档.md §3.1；
 * 由 shareHealth 定时任务每日 upsert，管理端分页拉趋势。
 * 来源：.docs/09-10/攒点工具需求方向规划.md R11
 */
@Table({
  tableName: 'share_health_snapshot',
  timestamps: false,
  indexes: [
    { fields: ['statDate'], unique: true, name: 'uk_share_health_statDate' },
    { fields: ['createdAt'], name: 'idx_share_health_createdAt' }
  ]
})
export default class ShareHealthSnapshot extends Model<ShareHealthSnapshotAttributes> implements ShareHealthSnapshotAttributes {
  @PrimaryKey
  @Column({
    type: DataType.CHAR(32),
    primaryKey: true,
    allowNull: false,
    defaultValue: () => uuidv4().replace(/-/g, '')
  })
  declare id: string

  /** 统计日期（一天一行，按 Asia/Shanghai 日界） */
  @Column({ type: DataType.DATEONLY, allowNull: false })
  declare statDate: string

  /** 冻结口径的统计结果（见需求文档 §3.1 metrics 结构） */
  @Column({ type: DataType.JSON, allowNull: false })
  declare metrics: any

  @Column({ type: DataType.DATE, allowNull: false, defaultValue: DataType.NOW })
  declare createdAt: Date
}
