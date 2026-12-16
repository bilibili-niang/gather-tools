import { Column, CreatedAt, DeletedAt, DataType, ForeignKey, Index, Model, Table, UpdatedAt } from 'sequelize-typescript'
import { v4 as uuidv4 } from 'uuid'
import ShareTagType from './ShareTagType'

/** 标签（挂在某个标签类型下的键值对；isBuiltin 的初始词表标签不可删除） */
@Table({
  tableName: 'shareTag',
  timestamps: true,
  paranoid: true,
  // 唯一索引必须定义在表级（AGENTS §17.13：列级 unique 在 sync({alter:true}) 下会产生重复索引）
  indexes: [{ fields: ['name'], name: 'uk_shareTag_name', unique: true }]
})
export default class ShareTag extends Model<ShareTag> {
  @Column({
    type: DataType.CHAR(32),
    primaryKey: true,
    allowNull: false,
    defaultValue: () => uuidv4().replace(/-/g, '')
  })
  declare id: string

  @Index
  @ForeignKey(() => ShareTagType)
  @Column({ type: DataType.CHAR(32), comment: '所属类型' })
  declare typeId: string

  @Column({ type: DataType.STRING(50), comment: '标签名（全局唯一，避免跨类型同名歧义）' })
  declare name: string

  @Column({ type: DataType.INTEGER, defaultValue: 0, comment: '排序' })
  declare sort: number

  @Column({ type: DataType.BOOLEAN, defaultValue: false, comment: '内置标签不可删除' })
  declare isBuiltin: boolean

  @CreatedAt
  declare createdAt: Date

  @UpdatedAt
  declare updatedAt: Date

  @DeletedAt
  declare deletedAt: Date | null
}
