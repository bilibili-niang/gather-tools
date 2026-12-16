/**
 * Play History Router - 装载播放记录 Controller（2026-10-15，全部 jwtMust）
 */

import { SwaggerRouter } from 'koa-swagger-decorator'
import { swaggerSpec } from '@/config/swagger'
import { PlayHistoryController } from '@/controller/PlayHistoryController'

const router = new SwaggerRouter({
  spec: swaggerSpec
})

router.swagger()
router.applyRoute(PlayHistoryController)

export default router
