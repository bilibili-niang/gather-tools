import './bootstrap-alias'
import dotenv from 'dotenv'
import path from 'path'
import fs from 'fs'
import { setupGlobalErrorHandler } from '@behind/utils'
import '@/config/db'
import { info, error, logDirectory } from '@/config/log4j'
import { loadEnvConfig } from '@/config/env'
import { initDatabase } from './utils/database-check'
import { scheduler } from '@/cron/scheduler'
import { seedBuiltinJobs } from '@/cron'

const NODE_ENV = process.env.NODE_ENV || 'production'
const envPath = path.resolve(process.cwd(), `.env.${NODE_ENV}`)
let env: Record<string, string | undefined>
if (fs.existsSync(envPath)) {
  env = dotenv.config({ path: envPath }).parsed || {}
  info(`[worker] 加载环境变量文件: .env.${NODE_ENV}`)
} else {
  env = dotenv.config().parsed || {}
  info('[worker] 加载默认环境变量文件: .env')
}

try {
  loadEnvConfig(env)
} catch (err) {
  error(`[worker] ❌ ${err instanceof Error ? err.message : String(err)}`)
  process.exit(1)
}

setupGlobalErrorHandler({
  logDir: logDirectory,
  filenamePrefix: 'koa-worker-error',
  consoleOutput: true
})

let shuttingDown = false
let reloadTimer: NodeJS.Timeout | null = null

const shutdown = async (signal: string) => {
  if (shuttingDown) return
  shuttingDown = true
  info(`[worker] 收到 ${signal}，停止调度...`)
  if (reloadTimer) clearInterval(reloadTimer)
  scheduler.stopAll()
  try {
    const sequelize = (await import('@/config/db')).default
    await sequelize.close()
    info('[worker] 数据库连接池已关闭')
  } catch (err) {
    error('[worker] 数据库连接池关闭失败:', err)
  }
  process.exit(0)
}

process.once('SIGINT', () => void shutdown('SIGINT'))
process.once('SIGTERM', () => void shutdown('SIGTERM'))

async function bootstrap() {
  if (process.env.PROCESS_ROLE !== 'worker') {
    error('[worker] PROCESS_ROLE 不是 worker，拒绝启动（API 进程不应运行 cron）')
    process.exit(1)
  }

  await initDatabase()
  await seedBuiltinJobs()

  // 与 main.ts 的非 HTTP 启动步骤保持一致：任务依赖 provider/LLM 配置
  try {
    const { providerConfigService } = await import('@/service/PanCrawl/search/providerConfigService')
    await providerConfigService.initialize()
    info('[worker] 搜索提供者配置初始化完成')
  } catch (err) {
    error('[worker] 搜索提供者配置初始化失败:', err)
  }
  try {
    const { llmProviderConfigService } = await import('@/service/Llm/llmProviderConfigService')
    await llmProviderConfigService.initialize()
    info('[worker] LLM 供应商配置初始化完成')
  } catch (err) {
    error('[worker] LLM 供应商配置初始化失败:', err)
  }

  // init 会重置僵死 running；worker 重启时这是正确语义
  await scheduler.init()
  info('[worker] cron scheduler 已启动')

  // API 只写 cron_job 不建 timer；worker 每分钟按 DB 增量同步启用状态
  reloadTimer = setInterval(() => {
    void scheduler.reload().catch(err => error('[worker] scheduler reload 失败:', err))
  }, 60_000)
  info('[worker] 调度 reload 定时器已启动（60s）')
}

void bootstrap().catch(err => {
  error('[worker] 启动失败:', err)
  process.exit(1)
})
