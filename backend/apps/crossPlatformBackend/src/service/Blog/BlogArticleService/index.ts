/**
 * BlogArticle Service - 博客文章业务逻辑（2026-10-13 博客功能）
 *
 * 语义：
 * - 公开读路径只见 status=PUBLISHED；作者管理路径全状态但强制 authorId 归属
 * - summary 未传时服务端从正文去格式截 120 字（产品行为，非兜底）
 * - 阅读数在公开详情原子自增（Model.increment，禁读改写）
 * - markdown 存原文不消毒；渲染侧由 @pkg/markdown 内置 DOMPurify 白名单净化
 */

import { Op, Sequelize } from 'sequelize'
import BlogArticle, { BLOG_STATUS, BlogArticleAttributes } from '@/schema/blog/BlogArticle'
import _BlogTag from '@/schema/blog/BlogTag'
import BlogArticleTag from '@/schema/blog/BlogArticleTag'
import { isBlogCategory } from '@/config/blogEnums'
import { BusinessError } from '@/utils'
import { normalizePositiveInt } from '@behind/common'
import _db from '@/config/db'
import { blogExtendService } from '@/service/Blog/BlogExtendService'

export type ArticleStatus = 0 | 1

export interface ArticlePayload {
  title: string
  content: string
  status: ArticleStatus
  summary?: string
  coverUrl?: string
  /** 分类 key（白名单校验在 controller/service） */
  category?: string
  /** 标签 id 列表（保存时全量重建关联） */
  tagIds?: string[]
  /** 字数（前端保存时计算） */
  wordCount?: number
}

const PAGE_MAX = 100

/** 列表查询不拖 MEDIUMTEXT 正文 */
const LIST_ATTRIBUTES: (keyof BlogArticleAttributes)[] = [
  'id', 'title', 'summary', 'coverUrl', 'status',
  'authorId', 'authorName', 'readCount', 'publishedAt', 'createdAt', 'updatedAt',
  'category', 'likeCount', 'commentCount', 'favoritedCount', 'wordCount'
]
/** 字数统计：去代码块/markdown 符号后的字符数（保存时算好入库，详情不再运行时解析） */
export const countWords = (content: string): number => {
  const text = content
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*_~`#>]/g, '')
    .replace(/\s+/g, '')
  return text.length
}

/** 热门榜内存缓存（单实例 5min，防高频打库） */
let _hotCache: { at: number; data: Array<{ id: string; title: string; readCount: number; likeCount: number }> } | null = null
const _HOT_CACHE_MS = 5 * 60 * 1000

/** 分页 size 规范化：收敛到 @behind/common 同实现（总案 P4）；re-export 维持测试 import 路径不变 */
export const normalizePageSize = (value: unknown, fallback: number, max: number = PAGE_MAX): number =>
  normalizePositiveInt(value, fallback, max)

/** markdown 去格式取纯文本（摘要截取用，纯函数） */
export const excerptFromMarkdown = (content: string, limit = 120): string => {
  const text = content
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/^\s*([-*+]|\d+\.)\s+/gm, '')
    .replace(/[*_~`#>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return text.slice(0, limit)
}

export const blogArticleService = {
  /** C 端公开分页列表（仅已发布；category/tagId/sort 筛选；卡片带 tags） */
  async listPublic(params: { current: number; size: number; keyword?: string; category?: string; tagId?: string; sort?: string }) {
    const where: Record<string, unknown> = { status: BLOG_STATUS.PUBLISHED }
    if (params.keyword) where.title = { [Op.like]: `%${params.keyword}%` }
    if (params.category && isBlogCategory(params.category)) where.category = params.category
    if (params.tagId) {
      const links = await BlogArticleTag.findAll({ where: { tagId: params.tagId }, attributes: ['articleId'] })
      const ids = links.map((l) => l.get({ plain: true }).articleId as string)
      if (!ids.length) {
        return { records: [], total: 0, current: params.current, size: params.size }
      }
      where.id = { [Op.in]: ids }
    }
    // sort=hot：阅读+点赞×3 加权（列表全量口径，热门榜另有 30 天窗口接口）
    const hotOrder = params.sort === 'hot'
    const { rows, count } = await BlogArticle.findAndCountAll({
      where,
      attributes: [...LIST_ATTRIBUTES],
      order: hotOrder
        ? [[Sequelize.literal('(`readCount` + `likeCount` * 3)'), 'DESC'], ['publishedAt', 'DESC']]
        : [['publishedAt', 'DESC'], ['id', 'ASC']],
      offset: (params.current - 1) * params.size,
      limit: params.size
    })
    const tagMap = await blogExtendService.attachTags(rows.map((r) => (r.get({ plain: true }) as any).id))
    return {
      records: rows.map((r) => {
        const plain = r.get({ plain: true }) as any
        return { ...plain, tags: tagMap.get(plain.id) ?? [] }
      }),
      total: count,
      current: params.current,
      size: params.size
    }
  },

  /** C 端公开详情（仅已发布）；副作用：阅读数原子自增 */
  async getPublicDetail(id: string) {
    const article = await BlogArticle.findOne({ where: { id, status: BLOG_STATUS.PUBLISHED } })
    if (!article) throw new BusinessError('文章不存在', 404)
    await BlogArticle.increment('readCount', { by: 1, where: { id } })
    const plain = article.get({ plain: true })
    return { ...plain, readCount: plain.readCount + 1 }
  },

  /** 作者视角取单篇（含草稿）；归属校验：非本人 403 */
  async getOwnArticle(id: string, authorId: string) {
    const article = await BlogArticle.findOne({ where: { id } })
    if (!article) throw new BusinessError('文章不存在', 404)
    if (article.authorId !== authorId) throw new BusinessError('只能操作自己的文章', 403)
    return article
  },

  /** 作者管理列表（本人全状态，按更新时间倒序） */
  async listOwn(params: { authorId: string; current: number; size: number; status?: number; keyword?: string }) {
    const where: Record<string, unknown> = { authorId: params.authorId }
    if (params.status !== undefined) where.status = params.status
    if (params.keyword) where.title = { [Op.like]: `%${params.keyword}%` }
    const { rows, count } = await BlogArticle.findAndCountAll({
      where,
      attributes: [...LIST_ATTRIBUTES],
      order: [['updatedAt', 'DESC'], ['id', 'ASC']],
      offset: (params.current - 1) * params.size,
      limit: params.size
    })
    return {
      records: rows.map((r) => r.get({ plain: true })),
      total: count,
      current: params.current,
      size: params.size
    }
  },

  /** 创建文章；发布态在此固化首次发布时间 */
  async create(params: { authorId: string; authorName: string; payload: ArticlePayload }) {
    const { payload } = params
    const summary = payload.summary?.trim() || excerptFromMarkdown(payload.content)
    const article = await BlogArticle.create({
      title: payload.title,
      content: payload.content,
      summary: summary.slice(0, 500),
      coverUrl: payload.coverUrl?.trim() || null,
      status: payload.status,
      category: isBlogCategory(payload.category) ? payload.category : '',
      wordCount: Math.max(0, Math.floor(payload.wordCount ?? 0)),
      authorId: params.authorId,
      authorName: params.authorName,
      readCount: 0,
      publishedAt: payload.status === BLOG_STATUS.PUBLISHED ? new Date() : null
    })
    if (payload.tagIds?.length) await blogExtendService.replaceArticleTags(article.id, payload.tagIds)
    return article
  },

  /** 更新文章（归属校验）；草稿→发布时补首次发布时间 */
  async update(id: string, authorId: string, payload: ArticlePayload) {
    const article = await this.getOwnArticle(id, authorId)
    const publishNow = payload.status === BLOG_STATUS.PUBLISHED
      && article.status !== BLOG_STATUS.PUBLISHED
      && !article.publishedAt
    const summary = payload.summary?.trim() || excerptFromMarkdown(payload.content)
    await article.update({
      title: payload.title,
      content: payload.content,
      summary: summary.slice(0, 500),
      coverUrl: payload.coverUrl?.trim() || null,
      status: payload.status,
      category: isBlogCategory(payload.category) ? payload.category : article.category,
      wordCount: Math.max(0, Math.floor(payload.wordCount ?? article.wordCount)),
      ...(publishNow ? { publishedAt: new Date() } : {})
    })
    if (payload.tagIds) await blogExtendService.replaceArticleTags(id, payload.tagIds)
    return article.reload()
  },

  /** 删除文章（软删，归属校验） */
  async remove(id: string, authorId: string) {
    const article = await this.getOwnArticle(id, authorId)
    await article.destroy()
  }
}
