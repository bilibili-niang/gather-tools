/**
 * AuthGithub Router - 装载 GitHub OAuth 登录 Controller（2026-10-28）
 */

import { SwaggerRouter } from 'koa-swagger-decorator'
import { swaggerSpec } from '@/config/swagger'
import AuthGithubController from '@/controller/AuthGithub/index'

const router = new SwaggerRouter({ spec: swaggerSpec })

router.swagger()

router.applyRoute(AuthGithubController)

export default router
