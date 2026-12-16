import { SwaggerRouter } from 'koa-swagger-decorator'
import { SeoController } from '@/controller/SeoController'
import { swaggerSpec } from '@/config/swagger'

/**
 * SEO 模块路由
 *
 * 暴露：
 * - GET  /seo/cron-trigger  （X-Secret 鉴权）
 * - POST /seo/push          （管理后台手动触发）
 * - GET  /seo/log           （推送日志列表）
 * - POST /seo/url-list      （添加待推送 URL）
 */
const router = new SwaggerRouter({
  spec: swaggerSpec
})

router.swagger()
router.applyRoute(SeoController)

export default router