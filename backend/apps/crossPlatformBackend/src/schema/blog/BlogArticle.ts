import { Column, CreatedAt, DataType, DeletedAt, Model, PrimaryKey, Table, UpdatedAt } from 'sequelize-typescript'
import { v4 as uuidv4 } from 'uuid'

/** 文章状态：0 草稿 / 1 发布 */
export const BLOG_STATUS = { DRAFT: 0, PUBLISHED: 1 } as const

export interface BlogArticleAttributes {
  id: string
  title: string
  summary: string | null
  coverUrl: string | null
  content: string
  status: number
  authorId: string
  authorName: string
  readCount: number
  category: string
  likeCount: number
  commentCount: number
  favoritedCount: number
  wordCount: number
  publishedAt: Date | null
  createdAt: Date
  updatedAt: Date
  deletedAt: Date | null
}

/**
 * 博客文章（2026-10-13 博客功能，需求：.docs/10-13/博客功能需求.md）
 * - content 存 markdown 原文，渲染侧经 @pkg/markdown 的 DOMPurify 白名单净化
 * - authorName 写入时固化作者名快照，列表免 join user 表
 * - 唯一/普通索引一律表级定义（AGENTS §17.13）
 */
@Table({
  tableName: 'blog_article',
  timestamps: true,
  updatedAt: true,
  paranoid: true,
  indexes: [
    { fields: ['status', 'publishedAt'], name: 'idx_blog_article_status_pub' },
    { fields: ['authorId'], name: 'idx_blog_article_author' },
    { fields: ['category', 'status', 'publishedAt'], name: 'idx_blog_article_category' }
  ]
})
export default class BlogArticle extends Model<BlogArticleAttributes> implements BlogArticleAttributes {
  @PrimaryKey
  @Column({
    type: DataType.CHAR(32),
    primaryKey: true,
    allowNull: false,
    defaultValue: () => uuidv4().replace(/-/g, '')
  })
  declare id: string

  @Column({ type: DataType.STRING(200), allowNull: false, comment: '标题' })
  declare title: string

  @Column({ type: DataType.STRING(500), allowNull: true, comment: '摘要（未传时服务端从正文截取）' })
  declare summary: string | null

  @Column({ type: DataType.STRING(500), allowNull: true, comment: '封面图站内地址 /upload/*' })
  declare coverUrl: string | null

  // MEDIUMTEXT 在 sequelize v6 无同名静态（DataTypes.MEDIUMTEXT=undefined，2026-10-27 实测），
  // 正确写法 TEXT('medium')——此前 (DataType as any).MEDIUMTEXT 实际是 undefined，靠回落推断才没炸
  @Column({ type: DataType.TEXT('medium'), allowNull: false, comment: '正文 markdown 原文' })
  declare content: string

  @Column({
    type: DataType.INTEGER,
    allowNull: false,
    defaultValue: BLOG_STATUS.DRAFT,
    comment: '状态：0 草稿 / 1 发布'
  })
  declare status: number

  @Column({ type: DataType.STRING(36), allowNull: false, comment: '作者 user.id' })
  declare authorId: string

  @Column({ type: DataType.STRING(50), allowNull: false, comment: '作者名快照' })
  declare authorName: string

  @Column({ type: DataType.INTEGER, allowNull: false, defaultValue: 0, comment: '阅读数（公开详情原子自增）' })
  declare readCount: number
  @Column({ type: DataType.STRING(50), allowNull: false, defaultValue: '', comment: '分类 key（字典 blogEnums）' })
  declare category: string
  @Column({ type: DataType.INTEGER, allowNull: false, defaultValue: 0 })
  declare likeCount: number
  @Column({ type: DataType.INTEGER, allowNull: false, defaultValue: 0 })
  declare commentCount: number
  @Column({ type: DataType.INTEGER, allowNull: false, defaultValue: 0 })
  declare favoritedCount: number
  @Column({ type: DataType.INTEGER, allowNull: false, defaultValue: 0, comment: '字数（保存时计算）' })
  declare wordCount: number

  @Column({ type: DataType.DATE, allowNull: true, comment: '首次发布时间' })
  declare publishedAt: Date | null

  @CreatedAt
  declare createdAt: Date

  @UpdatedAt
  declare updatedAt: Date

  @DeletedAt
  declare deletedAt: Date | null
}
