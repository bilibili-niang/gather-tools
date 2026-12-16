import { SwaggerRouter } from 'koa-swagger-decorator'
import { swaggerSpec } from '@/config/swagger'
import { WorkflowController, WorkflowTemplateController } from '@/controller/Workflow'

const router = new SwaggerRouter({
  spec: swaggerSpec
})

router.swagger()

router.applyRoute(WorkflowController)
router.applyRoute(WorkflowTemplateController)

export default router
