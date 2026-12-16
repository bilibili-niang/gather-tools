/**
 * 作品键别名表：旧 workKey → 新 workKey（2026-12-09）
 *
 * 注册为 Sequelize model 的目的：让 sync 认识该表、dropUnregisteredTables 不误删；
 * 表结构由迁移 2026-12-09-001 创建，本模型不定义额外索引。
 */
import { Table, Column, DataType, Model, PrimaryKey } from 'sequelize-typescript'

export interface ShareWorkKeyAliasAttributes {
  oldKey: string
  newKey: string
  createdAt: Date
}

@Table({
  tableName: 'share_work_key_alias',
  timestamps: true,
  updatedAt: false,
  paranoid: false
})
export default class ShareWorkKeyAlias extends Model<ShareWorkKeyAliasAttributes> implements ShareWorkKeyAliasAttributes {
  @PrimaryKey
  @Column({ type: DataType.STRING(191), allowNull: false })
  declare oldKey: string

  @Column({ type: DataType.STRING(191), allowNull: false })
  declare newKey: string

  @Column({ type: DataType.DATE, allowNull: false, defaultValue: DataType.NOW })
  declare createdAt: Date
}
