import { Column, CreatedAt, DataType, ForeignKey, Model, Table } from 'sequelize-typescript'
import { v4 as uuidv4 } from 'uuid'
import ShareTag from './ShareTag'

/** 资源-标签关联（多对多；一条资源可挂多个标签） */
@Table({
  tableName: 'shareTagMap',
  timestamps: true,
  updatedAt: false,
  paranoid: false,
  indexes: [
    // 唯一索引必须表级定义（AGENTS.md §17.13：列级 unique 会随 sync alter 生成重复索引）
    { fields: ['tagId', 'shareId'], name: 'uk_share_tag_map_pair', unique: true }
  ]
})
export default class ShareTagMap extends Model<ShareTagMap> {
  @Column({
    type: DataType.CHAR(32),
    primaryKey: true,
    allowNull: false,
    defaultValue: () => uuidv4().replace(/-/g, '')
  })
  declare id: string

  @ForeignKey(() => ShareTag)
  @Column({ type: DataType.CHAR(32), comment: '标签ID' })
  declare tagId: string

  @Column({ type: DataType.CHAR(32), comment: '资源ID' })
  declare shareId: string

  @CreatedAt
  declare createdAt: Date
}
