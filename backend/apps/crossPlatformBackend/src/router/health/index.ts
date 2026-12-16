import { SwaggerRouter } from 'koa-swagger-decorator'
import { Health } from '@/controller/Health'
import { swaggerSpec } from '@/config/swagger'

const router = new SwaggerRouter({
  spec: swaggerSpec
})
router.swagger()

router.applyRoute(Health)

export default router
