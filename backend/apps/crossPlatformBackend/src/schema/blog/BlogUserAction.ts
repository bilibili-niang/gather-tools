/**
 * BlogUserAction - 通用互动表（2026-10-15）：点赞/收藏，文章与评论共用。
 * uk (userId, actionType, targetType, targetId) 幂等；并发 toggle 冲突捕获后走删除分支。
 * actionType: 1 点赞 2 收藏；targetType: 1 文章 2 评论
 */
import { Column, CreatedAt, DataType, Index, Model, Table } from 'sequelize-typescript'
import { v4 as uuidv4 } from 'uuid'

export const BLOG_ACTION_TYPE = { LIKE: 1, FAVORITE: 2 } as const
export const BLOG_TARGET_TYPE = { ARTICLE: 1, COMMENT: 2 } as const

@Table({
  tableName: 'blog_user_action',
  timestamps: true,
  updatedAt: false,
  indexes: [
    { unique: true, fields: ['userId', 'actionType', 'targetType', 'targetId'], name: 'uk_blog_action' },
    { fields: ['targetType', 'targetId'], name: 'idx_blog_action_target' }
  ]
})
export default class BlogUserAction extends Model<BlogUserAction> {
  @Column({
    type: DataType.CHAR(32),
    primaryKey: true,
    allowNull: false,
    defaultValue: () => uuidv4().replace(/-/g, '')
  })
  declare id: string

  @Column({ type: DataType.CHAR(32), allowNull: false })
  @Index({ name: 'uk_blog_action', unique: true })
  declare userId: string

  @Column({ type: DataType.TINYINT, allowNull: false })
  @Index({ name: 'uk_blog_action', unique: true })
  declare actionType: number

  @Column({ type: DataType.TINYINT, allowNull: false })
  @Index({ name: 'uk_blog_action', unique: true })
  declare targetType: number

  @Column({ type: DataType.CHAR(32), allowNull: false })
  @Index({ name: 'uk_blog_action', unique: true })
  @Index({ name: 'idx_blog_action_target' })
  declare targetId: string

  @CreatedAt
  declare createdAt: Date
}
