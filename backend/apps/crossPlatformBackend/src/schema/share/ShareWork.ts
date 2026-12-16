/**
 * ShareWork model - 作品实体（2026-12-10 身份不可变改造）
 *
 * 一行 = 一部作品，id 为生成后永不改变的稳定身份。URL /share/work/{id} 直接用它。
 * 与 share_item 的关系：一个作品下可挂多个条目（多季 / 多来源），条目通过 workId 归属本作品。
 *
 * 为什么需要这张表（详见 .docs/12-10/作品身份不可变架构设计.md）：
 * 改造前"作品身份"= groupKey 去掉季号，而 groupKey 由匹配状态派生（t: 标题键 / e: 外部 ID）。
 * 重匹配 t:→e: 时旧条目被硬删、身份随之消失，导致 URL / 收藏 / sitemap 全部悬空。
 * 本表把身份从"派生的匹配状态"里解耦出来：重匹配只改 canonicalKey 与元数据，id 恒定。
 *
 * 表由迁移 2026-12-10-001 创建（含 share_item.workId 列与回填）。本 model 注册到 config/db.ts
 * 的目的：让 sequelize.sync() 认表、dropUnregisteredTables() 不误删（12-09 踩过的坑）。
 */
import { Table, Column, DataType, Model, PrimaryKey, Index } from 'sequelize-typescript'
import { v4 as uuidv4 } from 'uuid'
import type { ItemKind } from './ShareItem'

export interface ShareWorkAttributes {
  id: string
  kind: ItemKind
  title: string
  /** 当前主 workKey（去季），可随匹配状态变化；仅内部一致性用，不是身份 */
  canonicalKey: string
  /** 0=正常 1=隐藏 */
  status: number
  createdAt: Date
  updatedAt: Date
}

@Table({
  tableName: 'share_work',
  timestamps: true,
  paranoid: false,
  indexes: [
    { fields: ['canonicalKey'], name: 'idx_share_work_canonical' },
    { fields: ['status'], name: 'idx_share_work_status' }
  ]
})
export default class ShareWork extends Model<ShareWorkAttributes> implements ShareWorkAttributes {
  @PrimaryKey
  @Column({
    type: DataType.CHAR(32),
    primaryKey: true,
    allowNull: false,
    defaultValue: () => uuidv4().replace(/-/g, '')
  })
  declare id: string

  @Column({ type: DataType.STRING(10), allowNull: false, defaultValue: 'other' })
  declare kind: ItemKind

  @Column({ type: DataType.STRING(200), allowNull: false })
  declare title: string

  @Column({ type: DataType.STRING(191), allowNull: false })
  declare canonicalKey: string

  @Column({ type: DataType.TINYINT, allowNull: false, defaultValue: 0 })
  declare status: number

  declare createdAt: Date
  declare updatedAt: Date
}
