/**
 * ShareItemMap model - 资源↔条目关联边表（item 规范化后的多对多边）
 *
 * 需求：.docs/09-22/资源item化模型重构需求实现文档.md §5.1（0923-item-normalize 规范化改造）
 * 模型语义：一条边 = 「某资源（share）包含某逻辑条目（share_item）」及其在该资源文件树中的出现证据。
 * share_item 一行是全站唯一条目（黑镜 S4 全站一行）；同一条目被 N 个资源包含 = N 条边。
 * 条目级元数据（标题/海报/刮削信息）全站一份存 share_item；资源特有的识别证据与识别置信度挂本边：
 * - evidence：{paths: string[]（相对分享根）, sizeHint?}，同一条目在不同资源里的文件路径各不相同
 * - contentConfidence：该资源树上这次识别环节的置信度（LLM/agent 产出 0~1）
 * 逻辑引用 itemId → share_item.id、shareId → share.id（不建物理外键，项目惯例）。
 */
import { Table, Column, DataType, Model, PrimaryKey } from 'sequelize-typescript'
import { v4 as uuidv4 } from 'uuid'
import type { ItemEvidence } from './ShareItem'

export interface ShareItemMapAttributes {
  id: string
  /** 逻辑条目 share_item.id */
  itemId: string
  /** 资源 share.id */
  shareId: string
  /** {paths[], sizeHint?} 该条目在该资源树中的出现证据（路径相对分享根） */
  evidence: ItemEvidence | null
  /** 该资源内的识别置信度（LLM/agent 产出 0~1） */
  contentConfidence: number | null
  /** 0=正常 1=隐藏 */
  status: number
  createdAt: Date
  updatedAt: Date
}

@Table({
  tableName: 'share_item_map',
  timestamps: true,
  updatedAt: true,
  paranoid: false,
  indexes: [
    // 同一资源对同一条目至多一条边——唯一索引必须表级定义（§17.13 教训），禁止列上 unique
    { fields: ['itemId', 'shareId'], name: 'uk_share_item_map', unique: true },
    { fields: ['itemId'], name: 'idx_share_item_map_itemId' },
    { fields: ['shareId'], name: 'idx_share_item_map_shareId' }
  ]
})
export default class ShareItemMap extends Model<ShareItemMapAttributes> implements ShareItemMapAttributes {
  @PrimaryKey
  @Column({
    type: DataType.CHAR(32),
    primaryKey: true,
    allowNull: false,
    defaultValue: () => uuidv4().replace(/-/g, '')
  })
  declare id: string

  // 索引统一表级定义（见 @Table.indexes），列级 @Index 与表级同名会重复建索引
  @Column({ type: DataType.CHAR(32), allowNull: false, comment: '逻辑条目 share_item.id' })
  declare itemId: string

  @Column({ type: DataType.CHAR(32), allowNull: false, comment: '资源 share.id' })
  declare shareId: string

  @Column({ type: DataType.JSON, allowNull: true, comment: '{paths[], sizeHint?} 该条目在该资源树中的出现证据' })
  declare evidence: ItemEvidence | null

  @Column({ type: DataType.DOUBLE, allowNull: true, comment: '该资源内的识别置信度 0~1' })
  declare contentConfidence: number | null

  @Column({ type: DataType.TINYINT, allowNull: false, defaultValue: 0, comment: '0=正常 1=隐藏' })
  declare status: number

  declare createdAt: Date
  declare updatedAt: Date
}
