import Router from 'koa-router'

// 显式导入所有路由模块
import authWeappRouter from './authWeapp'
import decorateRouter from './decorate'
import fakeApiRouter from './fakeApi'
import iconsRouter from './icons'
import navigationRouter from './navigation'
import permissionRouter from './permission'
import resumeRouter from './resume'
import resumePublicRouter from './resume-public'
import roleRouter from './role'
import seoRouter from './seo'
import seoProtocolRouter from './seo-protocol'
import shareRouter from './share'
import staticRouter from './static'
import systemPageRouter from './systemPage'
import toolRouter from './tool'
import uploadRouter from './upload'
import userRouter from './user'
import userProfileRouter from './userProfile'
import weatherRouter from './weather'
import quizRouter from './quiz'

const indexRouter = new Router()

// 注册所有路由
const routers = [
  authWeappRouter,
  decorateRouter,
  fakeApiRouter,
  iconsRouter,
  navigationRouter,
  permissionRouter,
  resumeRouter,
  resumePublicRouter,
  roleRouter,
  seoRouter,
  seoProtocolRouter,
  shareRouter,
  staticRouter,
  systemPageRouter,
  toolRouter,
  uploadRouter,
  userRouter,
  userProfileRouter,
  weatherRouter,
  quizRouter
]

routers.forEach(router => {
  if (router?.routes) {
    indexRouter.use(router.routes() as any)
  }
})

export default indexRouter
