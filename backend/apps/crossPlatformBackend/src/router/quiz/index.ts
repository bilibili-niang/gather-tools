/**
 * Quiz Router - 装载 AI 答题 Controller（匿名出题答题 + 后台记录管理）
 * 需求：.docs/10-27/AI个性人物分析出题答题功能需求.md（2026-10-27）
 */

import { SwaggerRouter } from 'koa-swagger-decorator'
import { swaggerSpec } from '@/config/swagger'
import { AiQuizController } from '@/controller/Quiz/AiQuizController'

const router = new SwaggerRouter({ spec: swaggerSpec })

router.swagger()

router.applyRoute(AiQuizController)

export default router
