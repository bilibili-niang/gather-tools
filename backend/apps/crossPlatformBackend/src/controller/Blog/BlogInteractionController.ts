/**
 * BlogInteraction Controller - 博客互动（2026-10-15 对齐掘金改造）
 *
 * 公开：categories / tags / hot / related（无需登录）
 * 登录：点赞/收藏/评论（jwtMust；未登录由前端拉登录弹窗）
 * 管理：tags GET/POST（editor/admin，发布弹窗数据源）
 */
import { body, middlewares, responses, routeConfig, z } from 'koa-swagger-decorator'
import { Context } from 'koa'
import { ctxBody, ResponseCode, BusinessError } from '@/utils'
import { commonResponse, paginationData } from '@/controller/common'
import { jwtMust } from '@/middleware'
import { roleMust } from '@/middleware/permission'
import { getErrorMessage, getErrorCode } from '@/types/controller'
import type { KoaContextWithUser } from '@/types'
import { normalizePositiveInt } from '@behind/common'
import { blogExtendService } from '@/service/Blog/BlogExtendService'
import { blogInteractionService } from '@/service/Blog/BlogInteractionService'

const ID32_RE = /^[0-9a-fA-F]{32}$/
const id32 = z.string().regex(ID32_RE, 'id 格式非法')

class BlogInteractionController {
  // ==================== 公开读 ====================

  @routeConfig({
    method: 'get',
    path: '/blog/categories',
    summary: '博客分类列表（含各分类文章数）',
    tags: ['博客']
  })
  @responses(commonResponse({ data: z.array(z.object({ key: z.string(), name: z.string(), articleCount: z.number() })) }))
  async categories(ctx: Context) {
    try {
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取分类成功', data: await blogExtendService.categories() })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '获取分类失败', data: null })
    }
  }

  @routeConfig({
    method: 'get',
    path: '/blog/tags',
    summary: '标签云（按文章数降序；keyword 过滤 / limit 上限 100）',
    tags: ['博客']
  })
  @responses(commonResponse({ data: z.array(z.object({ id: z.string(), name: z.string(), articleCount: z.number() })) }))
  async tags(ctx: Context) {
    try {
      const q = ctx.query as any
      const data = await blogExtendService.tags({
        keyword: q.keyword ? String(q.keyword) : undefined,
        limit: normalizePositiveInt(q.limit, 30, 100)
      })
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取标签成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '获取标签失败', data: null })
    }
  }

  @routeConfig({
    method: 'get',
    path: '/blog/articles/hot',
    summary: '热门文章榜（近 30 天，阅读×1+点赞×3，缓存 5 分钟，默认 10 条）',
    tags: ['博客']
  })
  @responses(commonResponse({ data: z.array(z.object({ id: z.string(), title: z.string(), readCount: z.number(), likeCount: z.number() })) }))
  async hot(ctx: Context) {
    try {
      const q = ctx.query as any
      const data = await blogExtendService.hotList(normalizePositiveInt(q.limit, 10, 50))
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取热门榜成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '获取热门榜失败', data: null })
    }
  }

  @routeConfig({
    method: 'get',
    path: '/blog/articles/:id/related',
    summary: '相关文章（同标签 > 同分类 > 热门兜底，最多 8 条）',
    tags: ['博客']
  })
  @responses(commonResponse({ data: z.array(z.object({ id: z.string(), title: z.string(), readCount: z.number(), publishedAt: z.string().nullable() })) }))
  async related(ctx: Context) {
    try {
      const { id } = ctx.params as { id: string }
      if (!ID32_RE.test(id)) throw new BusinessError('文章不存在', 404)
      const data = await blogExtendService.related(id)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取相关文章成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '获取相关文章失败', data: null })
    }
  }

  // ==================== 登录互动 ====================

  @routeConfig({
    method: 'post',
    path: '/blog/articles/:id/like',
    summary: '文章点赞 / 取消（toggle 幂等）',
    tags: ['博客']
  })
  @middlewares([jwtMust])
  @responses(commonResponse({ data: z.object({ liked: z.boolean(), likeCount: z.number() }) }))
  async like(ctx: KoaContextWithUser) {
    try {
      const userId = String(ctx.decode?.id || '')
      const { id } = ctx.params as { id: string }
      if (!ID32_RE.test(id)) throw new BusinessError('文章不存在', 404)
      const data = await blogInteractionService.toggleArticleLike(userId, id)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: data.liked ? '已点赞' : '已取消点赞', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '点赞失败', data: null })
    }
  }

  @routeConfig({
    method: 'post',
    path: '/blog/articles/:id/favorite',
    summary: '文章收藏 / 取消（toggle 幂等）',
    tags: ['博客']
  })
  @middlewares([jwtMust])
  @responses(commonResponse({ data: z.object({ favorited: z.boolean(), favoritedCount: z.number() }) }))
  async favorite(ctx: KoaContextWithUser) {
    try {
      const userId = String(ctx.decode?.id || '')
      const { id } = ctx.params as { id: string }
      if (!ID32_RE.test(id)) throw new BusinessError('文章不存在', 404)
      const data = await blogInteractionService.toggleArticleFavorite(userId, id)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: data.favorited ? '已收藏' : '已取消收藏', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '收藏失败', data: null })
    }
  }

  @routeConfig({
    method: 'get',
    path: '/blog/articles/:id/comments',
    summary: '评论列表（两级组装；sort=hot|new；顶层分页 size≤50；登录态回填 liked）',
    tags: ['博客']
  })
  @middlewares([jwtMust])
  @responses(commonResponse({ data: paginationData() }))
  async comments(ctx: KoaContextWithUser) {
    try {
      const { id } = ctx.params as { id: string }
      if (!ID32_RE.test(id)) throw new BusinessError('文章不存在', 404)
      const q = ctx.query as any
      const viewerId = String(ctx.decode?.id || '') || undefined
      const data = await blogInteractionService.listComments(
        id,
        { current: q.current, size: q.size, sort: q.sort },
        viewerId
      )
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取评论成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '获取评论失败', data: null })
    }
  }

  @routeConfig({
    method: 'post',
    path: '/blog/articles/:id/comments',
    summary: '发表评论 / 回复（body: content 1~1000 字 + parentId?/replyToName?；60s 内 ≤5 条）',
    tags: ['博客']
  })
  @middlewares([jwtMust])
  @body(z.object({
    content: z.string().min(1).max(1000),
    parentId: id32.optional(),
    replyToName: z.string().max(50).optional()
  }))
  @responses(commonResponse({ data: z.any() }))
  async addComment(ctx: KoaContextWithUser) {
    try {
      const userId = String(ctx.decode?.id || '')
      const authorName = String(ctx.user?.userName || ctx.decode?.userName || '用户')
      const { id } = ctx.params as { id: string }
      if (!ID32_RE.test(id)) throw new BusinessError('文章不存在', 404)
      const data = await blogInteractionService.addComment(userId, authorName, id, ctx.parsed?.body as any)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '评论成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '评论失败', data: null })
    }
  }

  @routeConfig({
    method: 'post',
    path: '/blog/comments/:id/like',
    summary: '评论点赞 / 取消（toggle 幂等）',
    tags: ['博客']
  })
  @middlewares([jwtMust])
  @responses(commonResponse({ data: z.object({ liked: z.boolean(), likeCount: z.number() }) }))
  async commentLike(ctx: KoaContextWithUser) {
    try {
      const userId = String(ctx.decode?.id || '')
      const { id } = ctx.params as { id: string }
      if (!ID32_RE.test(id)) throw new BusinessError('评论不存在', 404)
      const data = await blogInteractionService.toggleCommentLike(userId, id)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: data.liked ? '已点赞' : '已取消点赞', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '点赞失败', data: null })
    }
  }

  // ==================== 编辑辅助（editor/admin） ====================

  @routeConfig({
    method: 'get',
    path: '/blog/manage/tags',
    summary: '全量标签（发布弹窗数据源）',
    tags: ['博客']
  })
  @middlewares([jwtMust, roleMust('editor', 'admin')])
  @responses(commonResponse({ data: z.array(z.object({ id: z.string(), name: z.string() })) }))
  async manageTags(ctx: Context) {
    try {
      const data = await blogExtendService.allTags()
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '获取标签成功', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '获取标签失败', data: null })
    }
  }

  @routeConfig({
    method: 'post',
    path: '/blog/manage/tags',
    summary: '新建标签（幂等：同名返回既有）',
    tags: ['博客']
  })
  @middlewares([jwtMust, roleMust('editor', 'admin')])
  @body(z.object({ name: z.string().min(1).max(30) }))
  @responses(commonResponse({ data: z.object({ id: z.string(), name: z.string() }) }))
  async createTag(ctx: Context) {
    try {
      const { name } = ctx.parsed?.body as { name: string }
      const data = await blogExtendService.createTag(name)
      ctx.body = ctxBody({ success: true, code: ResponseCode.OK, msg: '标签已就绪', data })
    } catch (e: unknown) {
      ctx.body = ctxBody({ success: false, code: getErrorCode(e), msg: getErrorMessage(e) || '创建标签失败', data: null })
    }
  }
}

export { BlogInteractionController }
