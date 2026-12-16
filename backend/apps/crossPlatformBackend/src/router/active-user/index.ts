import { SwaggerRouter } from 'koa-swagger-decorator'
import { swaggerSpec } from '@/config/swagger'
import { ActiveUserController } from '@/controller/ActiveUserController'

const router = new SwaggerRouter({ spec: swaggerSpec })

router.swagger()

router.applyRoute(ActiveUserController)

export default router
