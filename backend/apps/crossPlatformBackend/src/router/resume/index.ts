import { SwaggerRouter } from 'koa-swagger-decorator'
import { ResumeController } from '@/controller/Resume'
import { ResumeDeliverController } from '@/controller/Resume/DeliverController'
import { swaggerSpec } from '@/config/swagger'


const router = new SwaggerRouter({
  spec: swaggerSpec,
})
router.swagger()

router
  .applyRoute(ResumeController)
  .applyRoute(ResumeDeliverController)

export default router
