import { SwaggerRouter } from 'koa-swagger-decorator'
import { MetricsController } from '@/controller/Health/metrics'
import { swaggerSpec } from '@/config/swagger'

const router = new SwaggerRouter({
  spec: swaggerSpec
})
router.swagger()

router.applyRoute(MetricsController)

export default router
