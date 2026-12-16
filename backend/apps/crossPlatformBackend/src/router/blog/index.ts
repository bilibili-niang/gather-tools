/**
 * Blog Router - 装载博客文章 Controller（公开阅读 + 作者管理）
 * 需求：.docs/10-13/博客功能需求.md（2026-10-13）
 */

import { SwaggerRouter } from 'koa-swagger-decorator'
import { swaggerSpec } from '@/config/swagger'
import { BlogArticleController } from '@/controller/Blog'
import { BlogInteractionController } from '@/controller/Blog/BlogInteractionController'

const router = new SwaggerRouter({ spec: swaggerSpec })

router.swagger()

// 静态路由必须先于参数路由注册：koa-router 按 layer 注册顺序匹配、首个命中即止。
// BlogInteractionController 的 /blog/articles/hot 若排在 BlogArticleController 的
// /blog/articles/:id 之后，会被 :id 抢先命中（id='hot' 非法）→ 404「文章不存在」toast。
// 两段式 /:id/related|like|favorite 不与一段式 /:id 冲突，整体提前安全。
router.applyRoute(BlogInteractionController)
router.applyRoute(BlogArticleController)

export default router
