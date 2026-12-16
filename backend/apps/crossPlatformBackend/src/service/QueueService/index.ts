import { Queue, Worker, Job } from 'bullmq'
import { error, info } from '@/config/log4j'
import { createBullMQConnection } from '@/config/redis'
import { optimizeImageFile } from '@/utils/imageOptimize'

/**
 * BullMQ 队列基建 —— 商业化技术升级步骤 9
 *
 * 契约（§2 跨代理接口，media 代理在 Upload/index.ts 按此接线）：
 *   export async function enqueueImageOptimize(absPath: string): Promise<boolean>
 *   - true  = 已入队（后台 worker 异步调 optimizeImageFile）
 *   - false = disabled / 入队失败，调用方应同步执行 optimizeImageFile
 *
 * 降级纪律：无 REDIS_URL 整模块 disabled；任何队列异常都不影响业务请求（上传链路同步回退）。
 * 不触碰现有 19 个 cron job（文档 §1 决策 4：最小落地）。
 */

/** 队列名：大图压缩异步化 */
const QUEUE_NAME = 'image-optimize'

/**
 * BullMQ 连接：Queue 与 Worker 各自独占连接（Worker 内部使用阻塞命令，不能共享）。
 * 无 REDIS_URL 时两者均为 null → 整模块 disabled。
 */
const queueConnection = createBullMQConnection()
const workerConnection = createBullMQConnection()

/** 模块是否可用（仅 REDIS_URL 存在时启用） */
const enabled = queueConnection !== null && workerConnection !== null

let imageOptimizeQueue: Queue | null = null
let imageOptimizeWorker: Worker | null = null

if (enabled) {
  try {
    // 生产者：任务队列（job 参数见 enqueueImageOptimize）
    imageOptimizeQueue = new Queue(QUEUE_NAME, { connection: queueConnection! })

    // 消费者：并发 1，逐张压缩避免 sharp 打满 CPU
    imageOptimizeWorker = new Worker(
      QUEUE_NAME,
      async (job: Job) => {
        const { absPath } = job.data as { absPath: string }
        const res = await optimizeImageFile(absPath)
        info(`[Queue][${QUEUE_NAME}] 任务完成 job=${job.id} before=${res.before}B after=${res.after}B`)
      },
      { connection: workerConnection!, concurrency: 1 }
    )

    // 任务失败（含重试 2 次后仍失败）：error 级别落 app_log，便于排查；不影响其它任务
    imageOptimizeWorker.on('failed', (job, err) => {
      error(`[Queue][${QUEUE_NAME}] 任务失败 job=${job?.id} attempt=${job?.attemptsMade} absPath=${job?.data?.absPath}`, err as Error)
    })

    info(`[Queue][${QUEUE_NAME}] 队列基建已启用（REDIS_URL 已配置）`)
  } catch (e) {
    // 队列初始化失败：整体降级为 disabled，调用方同步回退，绝不让上传链路失败
    error(`[Queue][${QUEUE_NAME}] 队列初始化失败，已降级为同步回退模式`, e as Error)
    imageOptimizeQueue = null
    imageOptimizeWorker = null
  }
}

/**
 * 图片优化任务入队（§2 跨代理契约）
 *
 * @param absPath 图片绝对路径
 * @returns true=已入队（后台 worker 异步压缩）；false=disabled/入队失败，调用方应同步执行 optimizeImageFile
 */
export async function enqueueImageOptimize(absPath: string): Promise<boolean> {
  // disabled：无 REDIS_URL 或初始化失败 → 同步回退
  if (!imageOptimizeQueue) return false

  try {
    await imageOptimizeQueue.add(
      'optimize', // job 名称（processor 只读 data，名称仅用于检索/统计）
      { absPath },
      {
        attempts: 2, // 失败重试 2 次
        backoff: { type: 'exponential', delay: 5000 }, // 指数退避，首次 5s
        removeOnComplete: 100 // 保留最近 100 条完成记录，防 Redis 堆积
      }
    )
    info(`[Queue][${QUEUE_NAME}] 已入队 absPath=${absPath}`)
    return true
  } catch (e) {
    // 入队失败（Redis 抖动等）：同步回退（降级纪律）
    error(`[Queue][${QUEUE_NAME}] 入队失败，调用方将同步回退 absPath=${absPath}`, e as Error)
    return false
  }
}

/**
 * 关停队列基建（worker 先关、queue 后关；供 SIGTERM 钩子与测试使用）
 */
export async function closeQueueService(): Promise<void> {
  try {
    await imageOptimizeWorker?.close()
  } catch (e) {
    error(`[Queue][${QUEUE_NAME}] worker 关闭失败`, e as Error)
  }
  try {
    await imageOptimizeQueue?.close()
  } catch (e) {
    error(`[Queue][${QUEUE_NAME}] queue 关闭失败`, e as Error)
  }
}

// 关停钩子：模块内 process.once 自注册，不改 main.ts（与 main.ts 自身 shutdown 共存）。
// 测试环境跳过注册，避免干扰 CLI 的 SIGINT 默认退出行为。
if (enabled && process.env.NODE_ENV !== 'test') {
  process.once('SIGTERM', () => {
    void closeQueueService()
  })
  process.once('SIGINT', () => {
    void closeQueueService()
  })
}
