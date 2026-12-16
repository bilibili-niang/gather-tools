/**
 * ShareReport model - 网盘资源侵权投诉表
 *
 * C 端免登录提交（限流防滥用），管理端列表处理（标记已处理/忽略）。
 * 关联 share 主表（reportShareId）；资源被删除后投诉记录保留（paranoid 无级联）。
 */

import { Table, Column, DataType, Model, PrimaryKey } from 'sequelize-typescript'
import { v4 as uuidv4 } from 'uuid'

export interface ShareReportAttributes {
  id: string
  /** 被投诉资源 ID（share.id；资源删除后记录保留，处理时以 title/url 快照为准） */
  reportShareId: string
  /** 投诉类型：infringement=侵权 */
  reportType: string
  /** 投诉说明（用户填写，20~500 字） */
  reason: string
  /** 投诉人联系方式（选填，手机号/邮箱/微信号，≤100 字符） */
  contact: string | null
  /** 处理状态：0=待处理 / 1=已处理 / 2=已忽略 */
  status: number
  /** 处理备注（管理端填写） */
  handleNote: string | null
  createdAt: Date
  updatedAt: Date
}

/** 投诉状态枚举（shareEnums 同步维护，见 REPORT_STATUS） */
export const REPORT_STATUS = {
  PENDING: 0,
  HANDLED: 1,
  IGNORED: 2
} as const

export type ReportStatus = (typeof REPORT_STATUS)[keyof typeof REPORT_STATUS]

@Table({
  tableName: 'share_report',
  timestamps: true,
  paranoid: false,
  indexes: [
    { fields: ['reportShareId'], name: 'idx_share_report_shareId' },
    { fields: ['status', 'createdAt'], name: 'idx_share_report_status_createdAt' }
  ]
})
export default class ShareReport extends Model<ShareReportAttributes> implements ShareReportAttributes {
  @PrimaryKey
  @Column({
    type: DataType.CHAR(32),
    primaryKey: true,
    allowNull: false,
    defaultValue: () => uuidv4().replace(/-/g, '')
  })
  declare id: string

  @Column({ type: DataType.CHAR(32), allowNull: false })
  declare reportShareId: string

  /** 投诉类型：infringement=侵权（后续可扩展 other 等） */
  @Column({ type: DataType.STRING(30), allowNull: false, defaultValue: 'infringement' })
  declare reportType: string

  @Column({ type: DataType.STRING(500), allowNull: false })
  declare reason: string

  @Column({ type: DataType.STRING(100), allowNull: true })
  declare contact: string | null

  /** 0=待处理 / 1=已处理 / 2=已忽略 */
  @Column({ type: DataType.TINYINT, allowNull: false, defaultValue: 0 })
  declare status: number

  @Column({ type: DataType.STRING(255), allowNull: true })
  declare handleNote: string | null

  declare createdAt: Date
  declare updatedAt: Date
}
