import { Column, CreatedAt, DeletedAt, DataType, Model, Table, UpdatedAt } from 'sequelize-typescript'
import { v4 as uuidv4 } from 'uuid'

/** 标签类型（字典式分组："资源分类"为首个内置类型，页面按类型分页签管理） */
@Table({
  tableName: 'shareTagType',
  timestamps: true,
  paranoid: true,
  // 唯一索引必须定义在表级（AGENTS §17.13：列级 unique 在 sync({alter:true}) 下会产生重复索引）
  indexes: [{ fields: ['name'], name: 'uk_shareTagType_name', unique: true }]
})
export default class ShareTagType extends Model<ShareTagType> {
  @Column({
    type: DataType.CHAR(32),
    primaryKey: true,
    allowNull: false,
    defaultValue: () => uuidv4().replace(/-/g, '')
  })
  declare id: string

  @Column({ type: DataType.STRING(50), comment: '类型名称' })
  declare name: string

  @Column({ type: DataType.INTEGER, defaultValue: 0, comment: '排序' })
  declare sort: number

  @Column({ type: DataType.BOOLEAN, defaultValue: false, comment: '内置类型不可删除' })
  declare isBuiltin: boolean

  @CreatedAt
  declare createdAt: Date

  @UpdatedAt
  declare updatedAt: Date

  @DeletedAt
  declare deletedAt: Date | null
}
