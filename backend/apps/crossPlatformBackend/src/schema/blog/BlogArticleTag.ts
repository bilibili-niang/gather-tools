/**
 * BlogArticleTag - 文章↔标签 多对多（2026-10-15）
 * uk (articleId, tagId)；文章保存时全量重建关联（删旧插新，事务）。
 */
import { Column, CreatedAt, DataType, Index, Model, Table } from 'sequelize-typescript'
import { v4 as uuidv4 } from 'uuid'

@Table({
  tableName: 'blog_article_tag',
  timestamps: true,
  updatedAt: false,
  indexes: [
    { unique: true, fields: ['articleId', 'tagId'], name: 'uk_blog_article_tag' },
    { fields: ['tagId'], name: 'idx_blog_article_tag_tag' }
  ]
})
export default class BlogArticleTag extends Model<BlogArticleTag> {
  @Column({
    type: DataType.CHAR(32),
    primaryKey: true,
    allowNull: false,
    defaultValue: () => uuidv4().replace(/-/g, '')
  })
  declare id: string

  @Column({ type: DataType.CHAR(32), allowNull: false })
  @Index({ name: 'uk_blog_article_tag', unique: true })
  declare articleId: string

  @Column({ type: DataType.CHAR(32), allowNull: false })
  @Index({ name: 'uk_blog_article_tag', unique: true })
  @Index({ name: 'idx_blog_article_tag_tag' })
  declare tagId: string

  @CreatedAt
  declare createdAt: Date
}
