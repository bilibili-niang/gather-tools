import type { KoaContextWithUser } from '@/types'
/**
 * BlogArticle Controller - 博客文章（公开阅读 + 作者管理）
 *
 * 需求：.docs/10-13/博客功能需求.md（2026-10-13）
 * - 公开：GET /blog/articles、GET /blog/articles/:id（已发布口径，详情原子自增阅读数）
 * - 管理：/blog/manage/articles*，jwtMust + roleMust('editor','admin')，归属校验收敛在 Service
 * 惯例：控制器薄（解析参数 + try/catch ctxBody），逻辑在 BlogArticleService
 */

import { responses, routeConfig, z, middlewares } from 'koa-swagger-decorator'
import { Context } from 'koa'
import { ctxBody, ResponseCode, BusinessError } from '@/utils'
import { commonResponse, paginationData } from '@/controller/common'
import { normalizePositiveInt } from '@behind/common'
import { getErrorMessage, getErrorCode } from '@/types/controller'
import { jwtMust } from '@/middleware'
import { roleMust } from '@/middleware/permission'
import { blogArticleService } from '@/service/Blog/BlogArticleService'
import { blogExtendService } from '@/service/Blog/BlogExtendService'
import { isBlogCategory } from '@/config/blogEnums'

/** 32 位十六进制文章 id（CHAR(32) 主键，uuid 去连字符） */
const idRegex = /^[0-9a-fA-F]{32}$/

/** 正文上限：20 万字符（MEDIUMTEXT 远大于此，防异常大包） */
const CONTENT_MAX = 200_000

const parseArticlePayload = (raw: unknown) => {
  const body = (raw ?? {}) as Record<string, unknown>
  const title = typeof body.title === 'string' ? body.title.trim() : ''
  if (!title || title.length > 200) throw new BusinessError('标题必填且不超过 200 字')
  const content = typeof body.content === 'string' ? body.content : ''
  if (!content.trim()) throw new BusinessError('正文不能为空')
  if (content.length > CONTENT_MAX) throw new BusinessError(`正文不能超过 ${CONTENT_MAX} 字符`)
  const status = Number(body.status)
  if (status !== 0 && status !== 1) throw new BusinessError('status 仅支持 0/1')
  const summary = typeof body.summary === 'string' ? body.summary.trim().slice(0, 500) : undefined
  const coverUrl = typeof body.coverUrl === 'string' ? body.coverUrl.trim().slice(0, 500) : undefined
  // 2026-10-15 对齐掘金：分类（白名单）/标签/字数
  const category = typeof body.category === 'string' && isBlogCategory(body.category) ? body.category : undefined
  const tagIds = Array.isArray(body.tagIds)
    ? (body.tagIds as unknown[]).filter((v): v is string => typeof v === 'string' && idRegex.test(v)).slice(0, 10)
    : undefined
  const wordCount = Number.isFinite(Number(body.wordCount)) ? Math.max(0, Math.floor(Number(body.wordCount))) : undefined
  return { title, content, status: status as 0 | 1, summary, coverUrl, category, tagIds, wordCount }
}

class BlogArticleController {
  @routeConfig({
    method: 'get',
    path: '/blog/articles',
    summary: '博客公开列表（仅已发布，分页）',
    tags: ['博客']
  })
  @responses(commonResponse({
    data: paginationData()
  }))
  async publicList(ctx: Context) {
    try {
      const q = ctx.query as any
      const data = await blogArticleService.listPublic({
        keyword: q.keyword ? String(q.keyword) : undefined,
        category: q.category ? String(q.category) : undefined,
        tagId: q.tagId ? String(q.tagId) : undefined,
        sort: q.sort === 'hot' ? 'hot' : undefined,
        current: normalizePositiveInt(q.current, 1),
        size: normalizePositiveInt(q.size, 10, 50)
      })
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取文章列表成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '获取文章列表失败', data: null })
    }
  }

  @routeConfig({
    method: 'get',
    path: '/blog/articles/:id',
    summary: '博客公开详情（仅已发布；阅读数 +1）',
    tags: ['博客']
  })
  @responses(commonResponse({ data: z.any() }))
  async publicDetail(ctx: Context) {
    try {
      const { id } = ctx.params as { id: string }
      if (!idRegex.test(id)) throw new BusinessError('文章不存在', 404)
      const q = ctx.query as any
      const viewerId = String((ctx as KoaContextWithUser).decode?.id || '') || undefined
      const data = await blogExtendService.detailEnhanced(id, viewerId, q.anon ? String(q.anon).slice(0, 64) : undefined)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取文章详情成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '获取文章详情失败', data: null })
    }
  }

  @routeConfig({
    method: 'get',
    path: '/blog/manage/articles',
    summary: '我的文章列表（作者全状态，分页）',
    tags: ['博客']
  })
  @middlewares([jwtMust, roleMust('editor', 'admin')])
  @responses(commonResponse({
    data: paginationData()
  }))
  async manageList(ctx: Context) {
    try {
      const q = ctx.query as any
      let status: number | undefined
      if (q.status !== undefined && q.status !== '') {
        const n = Number(q.status)
        if (n !== 0 && n !== 1) throw new BusinessError('status 仅支持 0/1')
        status = n
      }
      const data = await blogArticleService.listOwn({
        authorId: String(ctx.state.user.id),
        status,
        keyword: q.keyword ? String(q.keyword) : undefined,
        current: normalizePositiveInt(q.current, 1),
        size: normalizePositiveInt(q.size, 20, 100)
      })
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取我的文章列表成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '获取我的文章列表失败', data: null })
    }
  }

  @routeConfig({
    method: 'get',
    path: '/blog/manage/articles/:id',
    summary: '我的文章详情（编辑回显，草稿可读；归属校验）',
    tags: ['博客']
  })
  @middlewares([jwtMust, roleMust('editor', 'admin')])
  @responses(commonResponse({ data: z.any() }))
  async manageDetail(ctx: Context) {
    try {
      const { id } = ctx.params as { id: string }
      if (!idRegex.test(id)) throw new BusinessError('文章不存在', 404)
      const article = await blogArticleService.getOwnArticle(id, String(ctx.state.user.id))
      const plain = article.get({ plain: true }) as any
      const tagMap = await blogExtendService.attachTags([id])
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取文章成功', data: { ...plain, tags: tagMap.get(id) ?? [] } })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '获取文章失败', data: null })
    }
  }

  @routeConfig({
    method: 'post',
    path: '/blog/manage/articles',
    summary: '创建文章（草稿或发布）',
    tags: ['博客']
  })
  @middlewares([jwtMust, roleMust('editor', 'admin')])
  @responses(commonResponse({ data: z.any() }))
  async create(ctx: Context) {
    try {
      const payload = parseArticlePayload(ctx.request.body)
      const article = await blogArticleService.create({
        authorId: String(ctx.state.user.id),
        authorName: String(ctx.state.user.userName),
        payload
      })
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '创建文章成功', data: article.get({ plain: true }) })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '创建文章失败', data: null })
    }
  }

  @routeConfig({
    method: 'put',
    path: '/blog/manage/articles/:id',
    summary: '更新文章（全量字段；归属校验）',
    tags: ['博客']
  })
  @middlewares([jwtMust, roleMust('editor', 'admin')])
  @responses(commonResponse({ data: z.any() }))
  async update(ctx: Context) {
    try {
      const { id } = ctx.params as { id: string }
      if (!idRegex.test(id)) throw new BusinessError('文章不存在', 404)
      const payload = parseArticlePayload(ctx.request.body)
      const article = await blogArticleService.update(id, String(ctx.state.user.id), payload)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '更新文章成功', data: article.get({ plain: true }) })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '更新文章失败', data: null })
    }
  }

  @routeConfig({
    method: 'delete',
    path: '/blog/manage/articles/:id',
    summary: '删除文章（软删；归属校验）',
    tags: ['博客']
  })
  @middlewares([jwtMust, roleMust('editor', 'admin')])
  @responses(commonResponse({ data: z.object({ id: z.string() }) }))
  async remove(ctx: Context) {
    try {
      const { id } = ctx.params as { id: string }
      if (!idRegex.test(id)) throw new BusinessError('文章不存在', 404)
      await blogArticleService.remove(id, String(ctx.state.user.id))
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '删除文章成功', data: { id } })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '删除文章失败', data: null })
    }
  }
}

export { BlogArticleController }
