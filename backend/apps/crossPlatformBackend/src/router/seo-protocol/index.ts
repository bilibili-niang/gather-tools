import { SwaggerRouter } from 'koa-swagger-decorator'
import { SeoProtocolController } from '@/controller/SeoProtocolController'
import { swaggerSpec } from '@/config/swagger'

/**
 * SEO 协议路由（公开访问，无 /api/ 前缀）
 *
 * 暴露：
 * - GET /robots.txt
 * - GET /sitemap.xml
 *
 * ⚠️ 与 router/seo 的区别：
 *   - router/seo         → /seo/* （Vercel Cron 推送 API，需要 X-Secret 鉴权）
 *   - router/seo-protocol → /robots.txt + /sitemap.xml （公开协议，给搜索引擎爬）
 *
 * 注册位置（仅顶级，不在 /api/ 下）：
 *   - router/index.ts  ✅ 注册（搜索引擎爬 robots/sitemap）
 *   - router/api-index.ts  ❌ 不注册（避免 /api/robots.txt 这种错误路径）
 */
const router = new SwaggerRouter({
  spec: swaggerSpec
})

router.swagger()
router.applyRoute(SeoProtocolController)

export default router