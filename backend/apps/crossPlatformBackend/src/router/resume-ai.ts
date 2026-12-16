/**
 * ResumeAI 路由（ENG-104 注册位）
 */
import { SwaggerRouter } from 'koa-swagger-decorator'
import { ResumeAiController } from '@/controller/Resume/ResumeAiController'
import { swaggerSpec } from '@/config/swagger'

const router = new SwaggerRouter({ spec: swaggerSpec })
router.swagger()
router.applyRoute(ResumeAiController)

export default router