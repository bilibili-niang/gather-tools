import { Sequelize } from 'sequelize-typescript'
import User from '@/schema/user'
import UserMessage from '@/schema/user/UserMessage'
import UserPlayHistory from '@/schema/user/UserPlayHistory'
import BlogTag from '@/schema/blog/BlogTag'
import BlogArticleTag from '@/schema/blog/BlogArticleTag'
import BlogComment from '@/schema/blog/BlogComment'
import BlogUserAction from '@/schema/blog/BlogUserAction'
import * as process from 'node:process'
import { info, error } from './log4j'
import Resume from '@/schema/resume'
import ResumeDeliver from '@/schema/resume/ResumeDeliver'
import IllegalRequest from '@/schema/illegalRequest'
import Navigation from '@/schema/navigation'
import SystemPage from '@/schema/systemPage'
import CustomPage from '@/schema/customPage'
import AuthWeapp from '@/schema/authWeapp'
import Role from '@/schema/role'
import UserRole from '@/schema/userRole'
import Permission from '@/schema/permission'
import RolePermission from '@/schema/rolePermission'
import SeoPushLog from '@/schema/SeoPushLog'
import SeoUrlList from '@/schema/SeoUrlList'
import ShareTagType from '@/schema/share/ShareTagType'
import ShareTag from '@/schema/share/ShareTag'
import ShareTagMap from '@/schema/share/ShareTagMap'
import Share from '@/schema/share/Share'
import ShareReport from '@/schema/share/ShareReport'
import ShareHealthSnapshot from '@/schema/share/ShareHealthSnapshot'
import ShareFilm from '@/schema/share/ShareFilm'
import ShareFilmMap from '@/schema/share/ShareFilmMap'
import ShareItem from '@/schema/share/ShareItem'
import ShareItemMap from '@/schema/share/ShareItemMap'
import ShareWorkKeyAlias from '@/schema/share/ShareWorkKeyAlias'
import ShareWork from '@/schema/share/ShareWork'
import TmdbMetaCache from '@/schema/share/TmdbMetaCache'
import PanCrawlTask from '@/schema/panCrawl/PanCrawlTask'
import Keyword from '@/schema/panCrawl/Keyword'
import CronJob from '@/schema/cron/CronJob'
import CronLog from '@/schema/cron/CronLog'
import CronConfig from '@/schema/cron/CronConfig'
import AppLog from '@/schema/log/AppLog'
import BlogArticle from '@/schema/blog/BlogArticle'
import AiQuiz from '@/schema/quiz/AiQuiz'
import QuizQuestionBank from '@/schema/quiz/QuizQuestionBank'
import WorkflowDefinition from '@/schema/workflow/WorkflowDefinition'
import WorkflowRun from '@/schema/workflow/WorkflowRun'
import WorkflowRunStep from '@/schema/workflow/WorkflowRunStep'
import WorkflowEmailTemplate from '@/schema/workflow/WorkflowEmailTemplate'
import MarketQuoteDaily from '@/schema/market/MarketQuoteDaily'
import MarketNews from '@/schema/market/MarketNews'
import MarketOutlook from '@/schema/market/MarketOutlook'
import MarketEventImpact from '@/schema/market/MarketEventImpact'
import MarketGoldQuote from '@/schema/market/MarketGoldQuote'
import MarketGoldAlert from '@/schema/market/MarketGoldAlert'
import MarketGoldQuoteIntraday from '@/schema/market/MarketGoldQuoteIntraday'

// 根据环境确定数据库名称
const NODE_ENV = process.env.NODE_ENV || 'local' // 默认使用 local 环境
info(`NODE_ENV: ${NODE_ENV}`)

// 根据运行环境选择不同的数据库名称
const getDatabaseName = () => {
  // 优先使用环境变量配置的数据库名
  if (process.env.DATABASE_NAME) {
    return process.env.DATABASE_NAME
  }
  // 如果没有配置，根据环境使用默认数据库名
  if (NODE_ENV === 'local') {
    return 'birthdayDb_test'
  }
  // 如果是生产环境，使用正式环境数据库
  return 'birthdayDb'
}

// 获取最终使用的数据库名称
const DATABASE_NAME = getDatabaseName()

// 记录当前环境和使用的数据库
info(`当前运行环境: ${NODE_ENV}`)
info(`使用数据库: ${DATABASE_NAME}`)

//实例化对象
const seq = new Sequelize(DATABASE_NAME, process.env.USER_NAME, process.env.DATABASE_PASSWORD, {
  dialect: 'mysql',
  host: process.env.DATABASE_HOST || '127.0.0.1',
  port: Number(process.env.DATABASE_PORT),
  logging: false,
  // 读写时区统一北京时间（2026-09-29 用户拍板，不必考虑旧数据）：写入 Date 按 +08:00
  // 字面值落库、读取也按 +08:00 解释——ORM 时间戳与 SQL NOW()（服务器北京时间）同口径，
  // 消除「ORM 写 UTC / NOW() 写北京」混存导致的跨表 8 小时观感差。
  // ⚠️ 旧数据（2026-09-29 前写入的 UTC 字面值）不迁移：切换后读出的 Date 对象会差 8 小时，
  // 随 7 天/90 天滚动清理自然淘汰；直查工具请按北京时间读。
  // 时区口径（2026-10-15 固化，全文见 .docs/10-15/数据库时区口径说明.md）：
  // 库内 DATETIME 一律为北京墙钟——写入时 Date 按 +08:00 序列化、读取按 +08:00 解析，
  // 应用内自洽；手写 SQL/报表禁止对业务时间列做 CONVERT_TZ/isToISO 换算（会偏 8 小时）
  timezone: '+08:00',
  models: [
    User,
    UserMessage,
    UserPlayHistory,
    BlogTag,
    BlogArticleTag,
    BlogComment,
    BlogUserAction,
    Resume,
    ResumeDeliver,
    IllegalRequest,
    Navigation,
    SystemPage,
    CustomPage,
    AuthWeapp,
    Role,
    UserRole,
    Permission,
    RolePermission,
    SeoPushLog,
    SeoUrlList,
    ShareReport,
    ShareTagType,
    ShareTag,
    ShareTagMap,
    Share,
    ShareHealthSnapshot,
    ShareFilm,
    ShareFilmMap,
    ShareItem,
    ShareItemMap,
    ShareWork,
    ShareWorkKeyAlias,
    TmdbMetaCache,
    PanCrawlTask,
    Keyword,
    CronJob,
    CronLog,
    CronConfig,
    AppLog,
    BlogArticle,
    WorkflowDefinition,
    WorkflowRun,
    WorkflowRunStep,
    WorkflowEmailTemplate,
    MarketQuoteDaily,
    MarketNews,
    MarketOutlook,
    MarketEventImpact,
    MarketGoldQuote,
    MarketGoldAlert,
    MarketGoldQuoteIntraday,
    AiQuiz,
    QuizQuestionBank
  ],
  pool: {
    max: 5,
    min: 0,
    acquire: 30000,
    idle: 10000
  },
  dialectOptions: {
    connectTimeout: 5000
  },
  query: {
    raw: false
  }
})

// 验证连接
seq.authenticate()
  .then(() => {
    info('数据库连接成功')
  })
  .catch((err: unknown) => {
    error(`无法连接到数据库: ${err}`)
  })

export default seq
