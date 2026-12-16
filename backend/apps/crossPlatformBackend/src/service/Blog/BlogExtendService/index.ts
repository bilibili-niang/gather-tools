/**
 * BlogExtend Service - 对齐掘金改造的公开读扩展（2026-10-15）
 * 分类计数 / 标签云 / 热门榜（5min 内存缓存）/ 相关文章 / 详情增强（tags+互动态+阅读防刷）
 * 拆独立文件：与 BlogArticleService（v1 核心 CRUD）解耦，互不干扰。
 */
import { Op, Sequelize } from 'sequelize'
import BlogArticle, { BLOG_STATUS } from '@/schema/blog/BlogArticle'
import BlogArticleTag from '@/schema/blog/BlogArticleTag'
import BlogTag from '@/schema/blog/BlogTag'
import BlogUserAction from '@/schema/blog/BlogUserAction'
import { BLOG_CATEGORIES, isBlogCategory } from '@/config/blogEnums'
import db from '@/config/db'
import BlogRepository from '@/repository/BlogRepository'
import { BusinessError } from '@/utils'

/** 热门榜内存缓存（单实例 5min，防高频打库） */
let hotCache: { at: number; data: Array<{ id: string; title: string; readCount: number; likeCount: number }> } | null = null
const HOT_CACHE_MS = 5 * 60 * 1000

/** 阅读数防刷：同 uid 同文章 6h 只 +1（内存表，单实例重启重置可接受） */
const readGuard = new Map<string, number>()

/** Blog 仓储（原生 SQL 治理后，JOIN/聚合查询统一走 schema 查询封装） */
const blogRepository = new BlogRepository()
const READ_GUARD_MS = 6 * 3600_000

const HOT_SCORE_SQL = '(`readCount` + `likeCount` * 3)'

export const blogExtendService = {
  /** 批量组装文章 tags（schema 查询下沉 BlogRepository.attachTags，原 JOIN SQL 已移除） */
  async attachTags(articleIds: string[]): Promise<Map<string, Array<{ id: string; name: string }>>> {
    return blogRepository.attachTags(articleIds)
  },

  /** 分类列表（公开口径：已发布文章按分类计数，含 0 计数分类） */
  async categories(): Promise<Array<{ key: string; name: string; articleCount: number }>> {
    const countBy = await blogRepository.countPublishedByCategory()
    return BLOG_CATEGORIES.map((c) => ({ key: c.key as string, name: c.name as string, articleCount: countBy.get(c.key as string) ?? 0 }))
  },

  /** 标签云（按文章数降序；软删标签不出现） */
  async tags(params: { keyword?: string; limit?: number }): Promise<Array<{ id: string; name: string; articleCount: number }>> {
    return blogRepository.tagCloud(params)
  },

  /** 重建文章标签关联（全量删旧插新，事务） */
  async replaceArticleTags(articleId: string, tagIds: string[]): Promise<void> {
    await db.transaction(async (t) => {
      await BlogArticleTag.destroy({ where: { articleId }, transaction: t })
      if (tagIds.length) {
        await BlogArticleTag.bulkCreate(
          tagIds.map((tagId) => ({ articleId, tagId })),
          { transaction: t, ignoreDuplicates: true }
        )
      }
    })
  },

  /** 新建标签（幂等：同名（含软删）返回既有；软删的恢复） */
  async createTag(name: string): Promise<{ id: string; name: string }> {
    const trimmed = name.trim()
    if (!trimmed || trimmed.length > 30) throw new BusinessError('标签名需 1~30 字', 400)
    const existing = await BlogTag.findOne({ where: { name: trimmed }, paranoid: false })
    if (existing) {
      if (existing.deletedAt) await existing.restore()
      return { id: existing.id, name: existing.name }
    }
    const tag = await BlogTag.create({ name: trimmed })
    return { id: tag.id, name: tag.name }
  },

  /** 全量标签（发布弹窗数据源） */
  async allTags(): Promise<Array<{ id: string; name: string }>> {
    const rows = await BlogTag.findAll({
      where: { deletedAt: null },
      attributes: ['id', 'name'],
      order: [['name', 'ASC']]
    })
    return rows.map((r) => r.get({ plain: true }) as { id: string; name: string })
  },

  /** 热门榜（近 30 天，阅读×1+点赞×3；缓存 5min） */
  async hotList(limit = 10): Promise<Array<{ id: string; title: string; readCount: number; likeCount: number }>> {
    if (hotCache && Date.now() - hotCache.at < HOT_CACHE_MS) return hotCache.data.slice(0, limit)
    const rows = await BlogArticle.findAll({
      where: {
        status: BLOG_STATUS.PUBLISHED,
        publishedAt: { [Op.gte]: new Date(Date.now() - 30 * 86400_000) }
      },
      attributes: ['id', 'title', 'readCount', 'likeCount'],
      order: [[Sequelize.literal(HOT_SCORE_SQL), 'DESC']],
      limit: 20
    })
    const data = rows.map((r) => {
      const p = r.get({ plain: true }) as any
      return { id: p.id, title: p.title, readCount: p.readCount, likeCount: p.likeCount }
    })
    hotCache = { at: Date.now(), data }
    return data.slice(0, limit)
  },

  /** 相关文章（同标签 > 同分类 > 热门兜底，去重最多 limit 条） */
  async related(articleId: string, limit = 8): Promise<Array<{ id: string; title: string; readCount: number; publishedAt: Date | null }>> {
    const article = await BlogArticle.findByPk(articleId, { attributes: ['id', 'category'] })
    if (!article) return []
    const category = (article.get({ plain: true }) as any).category as string
    const out: Array<{ id: string; title: string; readCount: number; publishedAt: Date | null }> = []
    const seen = new Set<string>([articleId])
    const push = (rows: any[]): boolean => {
      for (const p of rows) {
        if (seen.has(p.id)) continue
        seen.add(p.id)
        out.push({ id: p.id, title: p.title, readCount: Number(p.readCount), publishedAt: p.publishedAt })
        if (out.length >= limit) return false
      }
      return true
    }
    const byTag = await blogRepository.relatedByTag(articleId, limit)
    if (!push(byTag)) return out
    if (category && isBlogCategory(category)) {
      const byCat = await BlogArticle.findAll({
        where: { status: BLOG_STATUS.PUBLISHED, category, id: { [Op.notIn]: [...seen] } },
        attributes: ['id', 'title', 'readCount', 'publishedAt'],
        order: [['readCount', 'DESC']],
        limit: limit * 2
      })
      if (!push(byCat.map((r) => r.get({ plain: true })))) return out
    }
    const hot = await BlogArticle.findAll({
      where: { status: BLOG_STATUS.PUBLISHED, id: { [Op.notIn]: [...seen] } },
      attributes: ['id', 'title', 'readCount', 'publishedAt'],
      order: [[Sequelize.literal(HOT_SCORE_SQL), 'DESC']],
      limit
    })
    push(hot.map((r) => r.get({ plain: true })))
    return out
  },

  /** 详情增强：tags + isLiked/isFavorited（登录态回填）+ 阅读数防刷自增 */
  async detailEnhanced(id: string, viewerId?: string, anonymousUid?: string) {
    const article = await BlogArticle.findOne({ where: { id, status: BLOG_STATUS.PUBLISHED } })
    if (!article) throw new BusinessError('文章不存在', 404)
    const uid = viewerId || anonymousUid
    let incremented = false
    if (uid) {
      const key = `${id}:${uid}`
      const now = Date.now()
      const last = readGuard.get(key) ?? 0
      if (now - last > READ_GUARD_MS) {
        readGuard.set(key, now)
        await BlogArticle.increment('readCount', { by: 1, where: { id } })
        incremented = true
      }
    }
    const plain = article.get({ plain: true }) as any
    const tagMap = await this.attachTags([id])
    let isLiked = false
    let isFavorited = false
    if (viewerId) {
      const [likes, favs] = await Promise.all([
        BlogUserAction.count({ where: { userId: viewerId, actionType: 1, targetType: 1, targetId: id } }),
        BlogUserAction.count({ where: { userId: viewerId, actionType: 2, targetType: 1, targetId: id } })
      ])
      isLiked = likes > 0
      isFavorited = favs > 0
    }
    return {
      ...plain,
      readCount: plain.readCount + (incremented ? 1 : 0),
      tags: tagMap.get(id) ?? [],
      isLiked,
      isFavorited
    }
  }
}
