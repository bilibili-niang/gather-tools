import './bootstrap-alias'
import dotenv from 'dotenv'
import path from 'path'
import fs from 'fs'
import { setupGlobalErrorHandler } from '@behind/utils'
import app from './app'
import '@/config/db'
import { info, error, logDirectory } from '@/config/log4j'
import { loadEnvConfig } from '@/config/env'
import { initDatabase } from './utils/database-check'
import { PortManager } from './utils/port-manager'
import { jwtDecrypt } from '@/utils'
import { roleService } from '@/service/PermissionService'
import { RealtimeWebSocketGateway } from '@/realtime/wsGateway'
import { realtimeEventBus } from '@/realtime/eventBus'

// 根据 NODE_ENV 加载对应的环境变量文件
// 注意：编译后 __dirname 为 dist/src/，源码下为 src/；统一通过 process.cwd() 定位项目根目录
const NODE_ENV = process.env.NODE_ENV || 'development'
const envPath = path.resolve(process.cwd(), `.env.${NODE_ENV}`)
// 进程角色：API 默认 api（不建 cron timer、不跑启动采集）；仅 worker 进程承担 cron/采集
const isWorkerProcess = process.env.PROCESS_ROLE === 'worker'

// 如果特定环境文件存在，优先加载；否则加载默认 .env
let env: any
if (fs.existsSync(envPath)) {
  env = dotenv.config({ path: envPath }).parsed
  info(`加载环境变量文件: .env.${NODE_ENV}`)
} else {
  env = dotenv.config().parsed
  info('加载默认环境变量文件: .env')
}

// 启动前校验关键环境变量（zod schema，见 config/env.ts），fail-fast 并给出缺失/非法明细（避免 NaN 端口/undefined 密码引发的隐晦连接错误）
let _envCfg: ReturnType<typeof loadEnvConfig>
try {
  _envCfg = loadEnvConfig(env) // 校验失败抛 EnvValidationError（含逐项明细），捕获后打印并退出
} catch (err) {
  error(`❌ ${err instanceof Error ? err.message : String(err)}\n（请检查 ${NODE_ENV === 'development' ? '.env.development 或 .env' : `.env.${NODE_ENV}`}）`)
  process.exit(1)
}

// 设置全局错误处理器，崩溃兜底日志与 log4js 常规日志同目录（src/logs，不再散落 .log）
setupGlobalErrorHandler({
  logDir: logDirectory,
  filenamePrefix: 'koa-api-error',
  consoleOutput: true
})

let activeServer: ReturnType<typeof app.listen> | null = null
let activeGateway: RealtimeWebSocketGateway | null = null
let shuttingDown = false

const getWsToken = (request: import('node:http').IncomingMessage) => {
  const queryToken = new URL(request.url || '/', 'http://localhost').searchParams.get('token')
  if (queryToken) return queryToken
  const cookie = request.headers.cookie || ''
  return cookie.match(/(?:^|;\s*)Blade-Auth=([^;]+)/i)?.[1] || null
}

const createRealtimeGateway = () => new RealtimeWebSocketGateway(realtimeEventBus, {
  authorizeConnection: async request => {
    const token = getWsToken(request)
    if (!token) return null
    try {
      const payload = jwtDecrypt(token) as any
      return payload?.id ? { userId: String(payload.id) } : null
    } catch {
      return null
    }
  },
  authorizeSubscription: async (session, key) => {
    // 资源分享域的实时通道（爬取任务进度 / 链接检测进度 / TMDB 匹配进度 / 文件树刷新进度 / Excel 导入进度 / 条目刮削进度）+ 用户消息盒子（user-message:{userId}）要求 admin 角色
    const allowed =
      key.startsWith('pan-crawl:task:') ||
      key.startsWith('share:link-check:') ||
      key.startsWith('share:tmdb-enrich:') ||
      key.startsWith('share:file-tree-refresh:') ||
      key.startsWith('share:excel-import:') ||
      key.startsWith('share:item-enrich:') ||
      key.startsWith('share:meta-enrich:') ||
      key.startsWith('workflow:run:') ||
      key.startsWith('user-message:') ||
      key.startsWith('market:events:') ||
      key === 'market:gold'
    if (!allowed) return false
    const roles = await roleService.getUserRoleNames(session.userId)
    return roles.includes('admin')
  }
})

// 应用启动函数
const startServer = () => {
  const port = Number(env.PORT)
  const tryListen = async (retried = false) => {
    const server = app.listen(port, '0.0.0.0', () => {
      activeServer = server
      activeGateway = createRealtimeGateway()
      activeGateway.start().attach(server)
      info(`Server is running at http://localhost:${port}`)
      info(`WebSocket realtime is running at ws://localhost:${port}/ws/realtime`)
      info(`swaggerDoc is running at http://localhost:${port}/swagger-html`)
    })
    server.on('error', async (err: NodeJS.ErrnoException) => {
      if (err.code === 'EADDRINUSE' && !retried) {
        const result = await PortManager.handlePortConflict(port)
        if (result === 'retry') {
          tryListen(true)
        } else {
          process.exit(1)
        }
      } else if (err.code === 'EADDRINUSE' && retried) {
        error(`端口 ${port} 仍被占用，请手动检查后重试`)
        process.exit(1)
      } else {
        error('服务器启动失败:', err)
        process.exit(1)
      }
    })
  }
  void tryListen()
}

const shutdown = async (signal: string) => {
  if (shuttingDown) return
  shuttingDown = true
  info(`收到 ${signal}，开始关闭服务...`)
  await activeGateway?.close().catch(err => error('实时网关关闭失败:', err))
  await realtimeEventBus.close().catch(err => error('实时总线关闭失败:', err))
  if (activeServer) {
    // 等待在途请求排空，超时 10s 强制继续关停
    await Promise.race([
      new Promise<void>(resolve => activeServer?.close(() => resolve())),
      new Promise<void>(resolve => setTimeout(resolve, 10_000))
    ])
  }
  try {
    const sequelize = (await import('@/config/db')).default
    await sequelize.close()
    info('数据库连接池已关闭')
  } catch (err) {
    error('数据库连接池关闭失败:', err)
  }
  process.exit(0)
}

process.once('SIGINT', () => void shutdown('SIGINT'))
process.once('SIGTERM', () => void shutdown('SIGTERM'))

// 启动时自动进行数据库自检和初始化
async function bootstrap() {
  try {
    info('开始数据库自检和初始化...')
    await initDatabase()
    info('数据库自检和初始化完成，启动应用...')

    // 权限自动收集（2026-11-18 权限体系重建，需求文档 §5.1）：扫描 permMust 路由幂等 upsert 权限表。
    // 失败不阻塞启动——权限表未同步时 permMust 对未入树码按 403 安全失败 + error 告警
    try {
      const { permissionCollectorService } = await import('@/service/PermissionCollectorService')
      await permissionCollectorService.sync()
    } catch (err) {
      error(`权限收集失败（不阻塞启动）: ${err instanceof Error ? err.message : err}`)
    }

    // 僵尸任务进度行清理（2026-10-06）：进程重启会杀死进行中的批次任务，其消息盒子的
    // 「任务已开始」活进度行永远停在最后进度——启动时补「服务重启，任务已中断」终态。
    // fire-and-forget 不阻塞启动
    void (async () => {
      try {
        const { messageService } = await import('@/service/Message/MessageService')
        await messageService.finalizeStaleProgressMessages()
      } catch (e: any) {
        error(`僵尸进度行清理失败: ${e?.message || e}`)
      }
    })()

    // 先预载聚合快照，再启动预热，避免 preheat 的 listItems 与这里重复 parse 49MB JSON
    try {
      const { warmWorksSnapshot } = await import('@/service/Share/ShareService/worksAggregate')
      await warmWorksSnapshot()
    } catch (warmSnapErr) {
      error('[启动预热] 聚合快照预载失败（不影响启动）:', warmSnapErr)
    }

    // 列表接口冷启动预热（2026-10-04）：垫热 Sequelize 连接池与 share 表 buffer pool——
    // 实测冷首击 1.9s（连接池建立 340ms + 索引/数据页读盘），预热后热态 ~200ms；
    // 同时预热首页影片聚合（listItems works 缓存，冷构建跨网拉 15k 条目实测 ~17s）；
    // fire-and-forget 不阻塞启动，失败仅告警
    void (async () => {
      try {
        const { shareService } = await import('@/service/Share/ShareService')
        await shareService.list({ current: 1, size: 1, withDeleted: true })
        await shareService.list({ current: 1, size: 1, publicScope: true })
        await shareService.listItems({ current: 1, size: 1 })
        info('[启动预热] share 列表/影片聚合连接池与 buffer pool 已垫热')
      } catch (warmErr) {
        error('[启动预热] 失败（不影响应用启动）:', warmErr)
      }
    })()

    // 内置任务 seed 与调度解耦（2026-09-29）：无论调度开关与否都落库，
    // 管理端 cron 页才能看到/管理内置任务（此前 CRON_ENABLED 关闭时 treeRefresh
    // 等 seed 从未进生产库，自动补树无从开启）
    try {
      const { seedBuiltinJobs } = await import('@/cron')
      await seedBuiltinJobs()
    } catch (seedErr) {
      error('[cron] 内置任务 seed 失败（不影响应用启动）:', seedErr)
    }

    // 进程内调度只在 worker 进程启动；API 进程即使 CRON_ENABLED=true 也不建 timer
    if (isWorkerProcess && process.env.CRON_ENABLED === 'true') {
      const { startCrons } = await import('@/service/Cron')
      void startCrons()
    } else if (isWorkerProcess) {
      info('[cron] worker 进程 CRON_ENABLED !== "true"，未启动调度')
    } else {
      info('[cron] 当前为 API 进程，不启动进程内调度（由 worker 承担）')
    }

    // 初始化搜索提供者配置（从数据库加载配置到注册表）
    try {
      const { providerConfigService } = await import('@/service/PanCrawl/search/providerConfigService')
      await providerConfigService.initialize()
      info('[搜索提供者] 配置初始化完成')
    } catch (err) {
      error('[搜索提供者] 配置初始化失败:', err)
    }

    // 初始化 LLM 供应商配置（DB 空时按适配器注册表 + env key 播种；此后运行时只认 DB）
    try {
      const { llmProviderConfigService } = await import('@/service/Llm/llmProviderConfigService')
      await llmProviderConfigService.initialize()
      info('[LLM 供应商] 配置初始化完成')
    } catch (err) {
      error('[LLM 供应商] 配置初始化失败:', err)
    }

    // 恢复未完成的爬取任务（pending / running 超过 30 分钟）
    try {
      const { panCrawlService } = await import('@/service/PanCrawl/PanCrawlService')
      await panCrawlService.recoverStaleTasks()
    } catch (err) {
      error('恢复爬取任务失败:', err)
    }

    // 回收超时的工作流运行（running 超过 30 分钟——进程重启中断的 run 标 failed）
    try {
      const { workflowRunEngine } = await import('@/service/Workflow/RunEngine')
      const recovered = await workflowRunEngine.recoverStaleRuns()
      if (recovered) info(`[Workflow] 已回收 ${recovered} 个超时 running 运行`)
    } catch (err) {
      error('回收工作流超时运行失败:', err)
    }

    // 启动时自动执行一次网盘爬取任务：仅 worker 进程执行，API 进程不跑采集
    if (isWorkerProcess) {
      try {
      const { scheduler } = await import('@/cron/scheduler')
      const CronService = (await import('@/service/Cron/CronService')).default
      const CronJobRepository = (await import('@/repository/CronJobRepository')).default
      const cronService = new CronService()
      const cronJobRepo = new CronJobRepository()

      // 1. 查询当前 panCrawl 任务状态
      const jobs = await cronService.list({ type: 'panCrawl', current: 1, size: 100 })
      info(`[启动爬取] 查询到 ${jobs.records.length} 个 panCrawl 任务`)
      for (const j of jobs.records as any[]) {
        info(`[启动爬取]   - ${j.name}(${j.id}) status=${j.status}`)
      }

      // 2. 重置僵死 running（全表不限类型——进程重启后 running 必为僵死；下沉 repository 走 ORM）
      const resetCount = await cronJobRepo.resetRunning()
      if (resetCount > 0) {
        info(`[启动爬取] 重置 ${resetCount} 个僵死的 running 状态任务为 idle`)
        // 3. 重置后确认状态（reset 不改 enabled，下方启用过滤仍用重置前查询结果）
        const afterReset = await cronService.list({ type: 'panCrawl', current: 1, size: 100 })
        for (const j of afterReset.records as any[]) {
          info(`[启动爬取] 重置后状态: ${j.name} status=${j.status}`)
        }
      } else {
        info('[启动爬取] 没有需要重置的 running 状态任务')
      }

      // 只挑启用中的任务：管理员停用后重启不应再爬一轮（scheduled 触发在 scheduler.executeJob 已按 enabled 拦截，此处补启动路径）
      const enabledJobs = jobs.records.filter((j: any) => j.enabled)
      let targetJob = enabledJobs.length > 0 ? enabledJobs[0] as any : null

      // 存在任务但全部停用 → 尊重配置，跳过启动自动爬取
      if (!targetJob && jobs.records.length > 0) {
        info(`[启动爬取] ${jobs.records.length} 个 panCrawl 任务均已停用，跳过启动自动爬取`)
      }

      // 如果没有 panCrawl 任务（一条都不存在），自动创建一个默认的
      if (!targetJob && jobs.records.length === 0) {
        info('[启动爬取] 未找到网盘爬取任务，自动创建默认任务...')
        targetJob = await cronService.create('system', {
          name: '网盘爬取（每4-6小时随机）',
          type: 'panCrawl',
          description: '从豆瓣等网站获取热门影视，自动搜索网盘资源并导入 Share',
          scheduleType: 'cron',
          schedule: '0 */4 * * *',
          randomDelayMin: 0,
          randomDelayMax: 120,
          config: {
            keywordLimit: 20,
            pageLimit: 1,
            autoImport: true
          },
          enabled: true
        })
        info(`[启动爬取] 已创建默认任务: ${targetJob.name}(${targetJob.id})`)
      }

      if (targetJob) {
        info(`[启动爬取] 执行任务: ${targetJob.name}(${targetJob.id})`)
        await scheduler.executeJob(
          {
            id: targetJob.id,
            name: targetJob.name,
            type: targetJob.type,
            schedule: targetJob.schedule,
            scheduleType: targetJob.scheduleType,
            intervalValue: targetJob.intervalValue,
            intervalUnit: targetJob.intervalUnit,
            randomDelayMin: targetJob.randomDelayMin || 0,
            randomDelayMax: targetJob.randomDelayMax || 0,
            config: targetJob.config || {},
            enabled: true
          },
          'manual',
          true // fireAndForget，不阻塞启动流程
        )
        info('[启动爬取] 网盘爬取任务已触发（后台执行）')
      }
      } catch (err) {
        error('[启动爬取] 启动时执行网盘爬取任务失败:', err)
      }
    }

    startServer()
  } catch (err) {
    error('数据库自检失败，应用无法启动:', err)
    process.exit(1)
  }
}

bootstrap()

export {
  env
}
