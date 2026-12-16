import { SwaggerRouter } from 'koa-swagger-decorator'
import { swaggerSpec } from '@/config/swagger'
import { PanCrawlController, SearchProviderController } from '@/controller/PanCrawl'

const router = new SwaggerRouter({
  spec: swaggerSpec
})

router.swagger()

router.applyRoute(PanCrawlController)
router.applyRoute(SearchProviderController)

export default router
