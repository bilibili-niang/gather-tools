/**
 * BlogComment - 博客评论（2026-10-15，两级封顶：parentId NULL=顶层，回复挂顶层 id）
 * replyToName 冗余被回复人昵称；软删：有子回复时显示「已删除」占位。
 */
import { Column, CreatedAt, DataType, DeletedAt, Model, Table, UpdatedAt } from 'sequelize-typescript'
import { v4 as uuidv4 } from 'uuid'

@Table({
  tableName: 'blog_comment',
  timestamps: true,
  paranoid: true,
  indexes: [{ fields: ['articleId', 'parentId', 'createdAt'], name: 'idx_blog_comment_article' }]
})
export default class BlogComment extends Model<BlogComment> {
  @Column({
    type: DataType.CHAR(32),
    primaryKey: true,
    allowNull: false,
    defaultValue: () => uuidv4().replace(/-/g, '')
  })
  declare id: string

  @Column({ type: DataType.CHAR(32), allowNull: false })
  declare articleId: string

  /** NULL=顶层评论；否则为所属顶层评论 id（两级封顶，回复不再嵌套） */
  @Column({ type: DataType.CHAR(32), allowNull: true })
  declare parentId: string | null

  /** 被回复人昵称冗余（回复顶层时为空，展示「@某人」用） */
  @Column({ type: DataType.STRING(50), allowNull: true })
  declare replyToName: string | null

  @Column({ type: DataType.STRING(1000), allowNull: false })
  declare content: string

  @Column({ type: DataType.CHAR(32), allowNull: false })
  declare authorId: string

  @Column({ type: DataType.STRING(50), allowNull: false })
  declare authorName: string

  @Column({ type: DataType.INTEGER, allowNull: false, defaultValue: 0 })
  declare likeCount: number

  @CreatedAt
  declare createdAt: Date

  @UpdatedAt
  declare updatedAt: Date

  @DeletedAt
  declare deletedAt: Date | null
}
