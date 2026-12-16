/**
 * BlogTag - 博客标签（2026-10-15 对齐掘金改造）
 * 名称唯一（uk）；软删：被引用后删除走软删，article_tag 关联保留可恢复。
 */
import { Column, CreatedAt, DataType, DeletedAt, Model, Table, UpdatedAt } from 'sequelize-typescript'
import { v4 as uuidv4 } from 'uuid'

@Table({
  tableName: 'blog_tag',
  timestamps: true,
  paranoid: true,
  indexes: [{ unique: true, fields: ['name'], name: 'uk_blog_tag_name' }]
})
export default class BlogTag extends Model<BlogTag> {
  @Column({
    type: DataType.CHAR(32),
    primaryKey: true,
    allowNull: false,
    defaultValue: () => uuidv4().replace(/-/g, '')
  })
  declare id: string

  @Column({ type: DataType.STRING(30), allowNull: false })
  declare name: string

  @CreatedAt
  declare createdAt: Date

  @UpdatedAt
  declare updatedAt: Date

  @DeletedAt
  declare deletedAt: Date | null
}
