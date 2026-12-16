import { SwaggerRouter } from 'koa-swagger-decorator'
import { swaggerSpec } from '@/config/swagger'
import { MarketController, MarketGoldController } from '@/controller/Market'

const router = new SwaggerRouter({
  spec: swaggerSpec
})

router.swagger()

router.applyRoute(MarketController)
router.applyRoute(MarketGoldController)

export default router
