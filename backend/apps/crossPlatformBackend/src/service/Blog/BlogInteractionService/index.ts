/**
 * 博客互动/评论 Service（2026-10-15 对齐掘金改造）
 *
 * - 点赞/收藏/评论点赞：uk 幂等 toggle（并发冲突捕获后走删除分支，计数 increment/decrement 原子）
 * - 评论两级：parentId NULL=顶层，回复挂顶层 id；软删评论在有回复时显示「已删除」占位
 * - 频控：单用户 60s 内评论 ≤5 条
 */
import { Op, Sequelize } from 'sequelize'
import BlogComment from '@/schema/blog/BlogComment'
import BlogUserAction, { BLOG_ACTION_TYPE, BLOG_TARGET_TYPE } from '@/schema/blog/BlogUserAction'
import BlogArticle from '@/schema/blog/BlogArticle'
import { BusinessError } from '@behind/utils'
import { normalizePositiveInt } from '@behind/common'

const COMMENT_MIN = 1
const COMMENT_MAX = 1000
/** 单用户频控：60 秒内 ≤5 条 */
const RATE_WINDOW_MS = 60_000
const RATE_LIMIT = 5

export interface CommentRow {
  id: string
  content: string
  authorId: string
  authorName: string
  likeCount: number
  liked: boolean
  createdAt: Date
  replies: Array<{
    id: string
    content: string
    authorId: string
    authorName: string
    replyToName: string | null
    likeCount: number
    liked: boolean
    deleted: boolean
    createdAt: Date
  }>
}

export class BlogInteractionService {
  /** 通用 toggle：uk 冲突视为已存在 → 删除并返回 false（幂等） */
  private async toggle(userId: string, actionType: number, targetType: number, targetId: string): Promise<boolean> {
    try {
      await BlogUserAction.create({ userId, actionType, targetType, targetId } as any)
      return true
    } catch (e: any) {
      if (e?.name === 'SequelizeUniqueConstraintError') {
        await BlogUserAction.destroy({ where: { userId, actionType, targetType, targetId } })
        return false
      }
      throw e
    }
  }

  private async hasAction(userId: string, actionType: number, targetType: number, targetIds: string[]): Promise<Set<string>> {
    if (!targetIds.length) return new Set()
    const rows = await BlogUserAction.findAll({
      where: { userId, actionType, targetType, targetId: { [Op.in]: targetIds } },
      attributes: ['targetId']
    })
    return new Set(rows.map((r) => r.get({ plain: true }).targetId as string))
  }

  /** 文章点赞 toggle（并发幂等） */
  async toggleArticleLike(userId: string, articleId: string): Promise<{ liked: boolean; likeCount: number }> {
    const article = await BlogArticle.findByPk(articleId, { attributes: ['id'] })
    if (!article) throw new BusinessError('文章不存在', 404)
    const liked = await this.toggle(userId, BLOG_ACTION_TYPE.LIKE, BLOG_TARGET_TYPE.ARTICLE, articleId)
    await BlogArticle.update(
      { likeCount: Sequelize.literal(`GREATEST(likeCount + ${liked ? 1 : -1}, 0)`) } as any,
      { where: { id: articleId } }
    )
    const fresh = await BlogArticle.findByPk(articleId, { attributes: ['likeCount'] })
    return { liked, likeCount: Number(fresh?.get({ plain: true }).likeCount ?? 0) }
  }

  /** 文章收藏 toggle */
  async toggleArticleFavorite(userId: string, articleId: string): Promise<{ favorited: boolean; favoritedCount: number }> {
    const article = await BlogArticle.findByPk(articleId, { attributes: ['id'] })
    if (!article) throw new BusinessError('文章不存在', 404)
    const favorited = await this.toggle(userId, BLOG_ACTION_TYPE.FAVORITE, BLOG_TARGET_TYPE.ARTICLE, articleId)
    await BlogArticle.update(
      { favoritedCount: Sequelize.literal(`GREATEST(favoritedCount + ${favorited ? 1 : -1}, 0)`) } as any,
      { where: { id: articleId } }
    )
    const fresh = await BlogArticle.findByPk(articleId, { attributes: ['favoritedCount'] })
    return { favorited, favoritedCount: Number(fresh?.get({ plain: true }).favoritedCount ?? 0) }
  }

  /** 评论点赞 toggle */
  async toggleCommentLike(userId: string, commentId: string): Promise<{ liked: boolean; likeCount: number }> {
    const comment = await BlogComment.findByPk(commentId, { attributes: ['id'] })
    if (!comment) throw new BusinessError('评论不存在', 404)
    const liked = await this.toggle(userId, BLOG_ACTION_TYPE.LIKE, BLOG_TARGET_TYPE.COMMENT, commentId)
    await BlogComment.update(
      { likeCount: Sequelize.literal(`GREATEST(likeCount + ${liked ? 1 : -1}, 0)`) } as any,
      { where: { id: commentId } }
    )
    const fresh = await BlogComment.findByPk(commentId, { attributes: ['likeCount'] })
    return { liked, likeCount: Number(fresh?.get({ plain: true }).likeCount ?? 0) }
  }

  /** 发评论/回复（频控 60s≤5；文章存在性校验；评论数原子自增） */
  async addComment(
    userId: string,
    authorName: string,
    articleId: string,
    input: { content: string; parentId?: string; replyToName?: string }
  ): Promise<CommentRow> {
    const content = input.content?.trim()
    if (!content || content.length < COMMENT_MIN || content.length > COMMENT_MAX) {
      throw new BusinessError(`评论内容需 ${COMMENT_MIN}~${COMMENT_MAX} 字`, 400)
    }
    const article = await BlogArticle.findByPk(articleId, { attributes: ['id', 'deletedAt'] })
    if (!article || article.deletedAt) throw new BusinessError('文章不存在', 404)

    // 频控
    const since = new Date(Date.now() - RATE_WINDOW_MS)
    const recent = await BlogComment.count({ where: { authorId: userId, createdAt: { [Op.gte]: since } } })
    if (recent >= RATE_LIMIT) throw new BusinessError('评论太频繁，稍后再试', 429)

    // 回复挂顶层：parentId 必须是本文章的顶层评论（两级封顶）
    let parentId: string | null = null
    let replyToName: string | null = input.replyToName ?? null
    if (input.parentId) {
      const parent = await BlogComment.findByPk(input.parentId)
      if (!parent || parent.articleId !== articleId) throw new BusinessError('回复的评论不存在', 404)
      parentId = parent.parentId ?? parent.id // 对回复评论回复时收敛到其顶层
      if (!replyToName) replyToName = parent.authorName
    }

    const created = await BlogComment.create({
      articleId,
      parentId,
      replyToName,
      content,
      authorId: userId,
      authorName
    } as any)

    await BlogArticle.increment('commentCount', { by: 1, where: { id: articleId } })
    const articleRow = await BlogArticle.findByPk(articleId, { attributes: ['commentCount'] })

    void articleRow
    return {
      id: created.id,
      content: created.content,
      authorId: userId,
      authorName,
      likeCount: 0,
      liked: false,
      createdAt: created.createdAt,
      replies: []
    }
  }

  /** 评论列表：顶层分页（hot=点赞降序 / new=时间降序）+ 两级组装 + viewer 点赞回填 */
  async listComments(
    articleId: string,
    query: { current?: unknown; size?: unknown; sort?: string },
    viewerId?: string
  ): Promise<{ records: CommentRow[]; total: number; current: number; size: number }> {
    const current = normalizePositiveInt(query.current, 1)
    const size = Math.min(normalizePositiveInt(query.size, 20), 50)
    const hot = query.sort === 'hot'

    const { rows: tops, count: total } = await BlogComment.findAndCountAll({
      where: { articleId, parentId: null },
      order: hot ? [['likeCount', 'DESC'], ['createdAt', 'DESC']] : [['createdAt', 'DESC']],
      limit: size,
      offset: (current - 1) * size
    })
    const topIds = tops.map((t) => t.id)
    const replies = topIds.length
      ? await BlogComment.findAll({
          where: { articleId, parentId: { [Op.in]: topIds } },
          order: [['createdAt', 'ASC']]
        })
      : []

    const allIds = [...topIds, ...replies.map((r) => r.id)]
    const likedSet = viewerId ? await this.hasAction(viewerId, BLOG_ACTION_TYPE.LIKE, BLOG_TARGET_TYPE.COMMENT, allIds) : new Set<string>()

    const repliesByParent = new Map<string, any[]>()
    for (const r of replies) {
      const plain = r.get({ plain: true })
      const arr = repliesByParent.get(plain.parentId) ?? []
      arr.push({
        id: plain.id,
        content: plain.deletedAt ? '该评论已删除' : plain.content,
        authorId: plain.authorId,
        authorName: plain.authorName,
        replyToName: plain.replyToName,
        likeCount: plain.likeCount,
        liked: likedSet.has(plain.id),
        deleted: !!plain.deletedAt,
        createdAt: plain.createdAt
      })
      repliesByParent.set(plain.parentId, arr)
    }

    const records = tops.map((t) => {
      const p = t.get({ plain: true })
      return {
        id: p.id,
        content: p.content,
        authorId: p.authorId,
        authorName: p.authorName,
        likeCount: p.likeCount,
        liked: likedSet.has(p.id),
        createdAt: p.createdAt,
        replies: repliesByParent.get(p.id) ?? []
      }
    })
    return { records, total, current, size }
  }
}

export const blogInteractionService = new BlogInteractionService()
