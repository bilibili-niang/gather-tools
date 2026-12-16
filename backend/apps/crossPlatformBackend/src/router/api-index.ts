import Router from 'koa-router'
import authWeappRouter from './authWeapp'
import blogRouter from './blog'
import decorateRouter from './decorate'
import fakeApiRouter from './fakeApi'
import iconsRouter from './icons'
import navigationRouter from './navigation'
import permissionRouter from './permission'
import resumeRouter from './resume'
import resumePublicRouter from './resume-public'
import resumeAiRouter from './resume-ai'
import roleRouter from './role'
import seoRouter from './seo'
import shareRouter from './share'
import messageRouter from './message'
import playHistoryRouter from './play-history'
import cronRouter from './cron'
import healthRouter from './health'
import metricsRouter from './metrics'
import panCrawlRouter from './pan-crawl'
import staticRouter from './static'
import systemPageRouter from './systemPage'
import toolRouter from './tool'
import uploadRouter from './upload'
import userRouter from './user'
import userProfileRouter from './userProfile'
import weatherRouter from './weather'
import workflowRouter from './workflow'
import marketRouter from './market'
import llmRouter from './llm'
import quizRouter from './quiz'
import authGithubRouter from './auth-github'
import activeUserRouter from './active-user'

const apiRouter = new Router({ prefix: '/api' })

const routers = [
  authWeappRouter,
  blogRouter,
  decorateRouter,
  fakeApiRouter,
  iconsRouter,
  navigationRouter,
  permissionRouter,
  resumeRouter,
  resumePublicRouter,
  resumeAiRouter,
  roleRouter,
  seoRouter,
  shareRouter,
  messageRouter,
  playHistoryRouter,
  cronRouter,
  healthRouter,
  metricsRouter,
  panCrawlRouter,
  staticRouter,
  systemPageRouter,
  toolRouter,
  uploadRouter,
  userRouter,
  userProfileRouter,
  weatherRouter,
  workflowRouter,
  marketRouter,
  llmRouter,
  quizRouter,
  authGithubRouter,
  activeUserRouter
]

routers.forEach(router => {
  if (router?.routes) {
    apiRouter.use(router.routes() as any)
  }
})

export default apiRouter
