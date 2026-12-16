import { SwaggerRouter } from 'koa-swagger-decorator'
import { ResumePublicController } from '@/controller/Resume/PublicController'
import { swaggerSpec } from '@/config/swagger'

/**
 * 公开简历路由（不需要鉴权）
 *
 * 暴露：
 * - GET /resume/public-list     公开简历列表（SSG 用）
 * - GET /resume/public-detail/:id 公开简历详情（SSG 用，预留）
 *
 * 与业务路由（router/resume）隔离：业务路由挂 JWT 中间件，公开接口不挂。
 *
 * ⚠️ 启用条件：env RESUME_PUBLIC_V2_ENABLED=true
 *    即使启用，当前实现也返回所有未删除简历（无 isPublic 字段过滤）
 *    详见 src/controller/Resume/PUBLIC_API_README.md
 */
const router = new SwaggerRouter({
  spec: swaggerSpec
})
router.swagger()

router.applyRoute(ResumePublicController)

export default router