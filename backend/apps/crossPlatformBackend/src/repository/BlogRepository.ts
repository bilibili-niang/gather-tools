/**
 * Blog Repository（2026-11-19 原生 SQL 治理）
 *
 * 承接 BlogExtendService 原有 4 处 db.query 原生 JOIN（AGENTS §17.19 违规），
 * 改为 schema 查询（两步点查 + 内存组装）：
 * - blog_article_tag 有 uk(articleId,tagId) 与 idx(tagId) 索引，两步查询走索引点查
 * - 关联量级 = 单文章标签数 / 标签文章数（十量级），内存组装开销可忽略
 * - 查询口径（软删过滤/状态过滤/排序）与原 SQL 逐条对齐
 */
import { Op, fn, col } from 'sequelize'
import BlogArticle, { BLOG_STATUS } from '@/schema/blog/BlogArticle'
import BlogArticleTag from '@/schema/blog/BlogArticleTag'
import BlogTag from '@/schema/blog/BlogTag'
import { BaseRepository } from './BaseRepository'

export default class BlogRepository extends BaseRepository<BlogArticle> {
  constructor() {
    super(BlogArticle)
  }

  /**
   * 批量组装文章 tags（原 attachTags JOIN）：
   * ① 取 articleId ∈ ids 的关联行（含 tagId）② 取存活标签 ③ 内存按 articleId 分组。
   * 返回 Map<articleId, Array<{id,name}>>，键覆盖关系与原 SQL 一致（无关联的文章无键）。
   */
  async attachTags(articleIds: string[]): Promise<Map<string, Array<{ id: string; name: string }>>> {
    if (!articleIds.length) return new Map()
    const maps = await BlogArticleTag.findAll({
      where: { articleId: { [Op.in]: articleIds } } as any,
      attributes: ['articleId', 'tagId', 'createdAt'],
      order: [['createdAt', 'ASC']],
      raw: true
    } as any)
    const tagIds = [...new Set(maps.map(m => m.tagId as string))]
    const tags = tagIds.length
      ? (await BlogTag.findAll({
          where: { id: { [Op.in]: tagIds } } as any,
          attributes: ['id', 'name'],
          raw: true
        } as any)) as Array<{ id: string; name: string }>
      : []
    const tagNameById = new Map(tags.map(t => [t.id, t.name]))
    const out = new Map<string, Array<{ id: string; name: string }>>()
    for (const m of maps) {
      const name = tagNameById.get(m.tagId as string)
      if (!name) continue // 原 SQL JOIN blog_tag ON t.deletedAt IS NULL：软删标签不入组
      const arr = out.get(m.articleId as string) ?? []
      arr.push({ id: m.tagId as string, name })
      out.set(m.articleId as string, arr)
    }
    return out
  }

  /**
   * 分类列表（公开口径）：已发布文章按分类计数，含 0 计数分类（原 categories GROUP BY）。
   * schema 查询走 attributes + group，软删由 paranoid 自动过滤。
   */
  async countPublishedByCategory(): Promise<Map<string, number>> {
    const rows = (await this.model.findAll({
      where: { status: BLOG_STATUS.PUBLISHED } as any,
      attributes: ['category', [fn('COUNT', col('id')), 'n']],
      group: ['category'],
      raw: true
    } as any)) as unknown as Array<{ category: string; n: number }>
    return new Map(rows.filter(r => r.category).map(r => [r.category, Number(r.n)]))
  }

  /**
   * 标签云（按文章数降序；软删标签不出现；keyword 过滤可选）（原 tags LEFT JOIN + GROUP BY）：
   * ① 存活标签（keyword 过滤）② 关联行全量按 tagId 计数 ③ 内存组装排序截断。
   * 关联行全量 = 文章×标签映射总量（千量级），attributes 只取 tagId 控制传输。
   */
  async tagCloud(params: { keyword?: string; limit?: number }): Promise<Array<{ id: string; name: string; articleCount: number }>> {
    const limit = Math.min(params.limit ?? 30, 100)
    const kw = params.keyword?.trim()
    const tags = (await BlogTag.findAll({
      where: kw ? { name: { [Op.like]: `%${kw}%` } } : ({} as any),
      attributes: ['id', 'name'],
      raw: true
    } as any)) as Array<{ id: string; name: string }>
    if (!tags.length) return []
    const counts = (await BlogArticleTag.findAll({
      attributes: ['tagId', [fn('COUNT', col('articleId')), 'n']],
      group: ['tagId'],
      raw: true
    } as any)) as unknown as Array<{ tagId: string; n: number }>
    const countBy = new Map(counts.map(c => [c.tagId, Number(c.n)]))
    return tags
      .map(t => ({ id: t.id, name: t.name, articleCount: countBy.get(t.id) ?? 0 }))
      .sort((a, b) => b.articleCount - a.articleCount || a.name.localeCompare(b.name))
      .slice(0, limit)
  }

  /**
   * 相关文章·同标签段（原 related 的第一段三表 JOIN）：
   * ① 本文章的标签集 ② 同标签的其他已发布文章（去重、排除自身）③ 内存按热度 readCount+likeCount*3 降序。
   * 返回已排序的 limit*2 条候选（与原 SQL LIMIT :limit×2 对齐），不足由调用方按分类/热门补齐。
   */
  async relatedByTag(
    articleId: string,
    limit: number
  ): Promise<Array<{ id: string; title: string; readCount: number; publishedAt: Date | null }>> {
    const mine = (await BlogArticleTag.findAll({
      where: { articleId } as any,
      attributes: ['tagId'],
      raw: true
    } as any)) as Array<{ tagId: string }>
    if (!mine.length) return []
    const links = (await BlogArticleTag.findAll({
      where: { tagId: { [Op.in]: mine.map(m => m.tagId) } } as any,
      attributes: ['articleId'],
      raw: true
    } as any)) as Array<{ articleId: string }>
    const candidateIds = [...new Set(links.map(l => l.articleId))].filter(id => id !== articleId)
    if (!candidateIds.length) return []
    const rows = (await this.model.findAll({
      where: { id: { [Op.in]: candidateIds }, status: BLOG_STATUS.PUBLISHED } as any,
      attributes: ['id', 'title', 'readCount', 'likeCount', 'publishedAt'],
      raw: true
    } as any)) as Array<{ id: string; title: string; readCount: number; likeCount: number; publishedAt: Date | null }>
    return rows
      .map(r => ({ ...r, likeCount: Number(r.likeCount), heat: Number(r.readCount) + Number(r.likeCount) * 3 }))
      .sort((a, b) => b.heat - a.heat)
      .slice(0, limit * 2)
      .map(({ id, title, readCount, publishedAt }) => ({ id, title, readCount, publishedAt }))
  }
}
