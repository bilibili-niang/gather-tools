/**
 * Message Router - 装载用户消息盒子 Controller（0925）
 */

import { SwaggerRouter } from 'koa-swagger-decorator'
import { swaggerSpec } from '@/config/swagger'
import { MessageController } from '@/controller/message'

const router = new SwaggerRouter({
  spec: swaggerSpec
})

router.swagger()
router.applyRoute(MessageController)

export default router
