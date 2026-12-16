/**
 * F6 进程隔离与崩溃恢复：分析任务管理器。
 * worker 可死可重生（退避 1s/2s → 第 3 次熔断，熔断按"同一任务"计数）；
 * GUI 永不陪葬——main 进程永不执行解析（界面规范 §1）。
 */
import { EventEmitter } from 'node:events'
import * as path from 'node:path'
import { Worker } from 'node:worker_threads'
import type { AnalyzeProgress, AnalyzeResult } from '../../engine/src/pipeline'

export type EngineHealth = 'normal' | 'recovering' | 'breaker-open' | 'oom-abort'

export interface AnalyzeTaskOptions {
  respectGitignore?: boolean
  customExclude?: string[]
  customInclude?: string[]
  entries?: string[]
  perfMode?: 'auto' | 0 | 1 | 2
}

export interface AnalyzeTaskEvents {
  progress: (jobId: string, progress: AnalyzeProgress) => void
  finished: (jobId: string, result: AnalyzeResult) => void
  health: (state: EngineHealth, info: { crashCount?: number; lastError?: string }) => void
}

const MAX_AUTO_RETRY = 3
const BACKOFF_MS = [1000, 2000]

export class AnalyzeManager extends EventEmitter {
  private worker: Worker | null = null
  private currentJobId: string | null = null
  private currentRoot: string | null = null
  private currentOptions: AnalyzeTaskOptions | null = null
  private crashCountForTask = 0
  private health: EngineHealth = 'normal'
  private lastError: string | undefined
  private cancelled = false
  /** 最近一次成功分析的完整结果（查询通道的数据源；A3 落盘之外还留内存态供 IPC 即时查询） */
  lastResult: AnalyzeResult | null = null
  lastProjectRoot: string | null = null

  constructor(private readonly workerEntry: string) {
    super()
  }

  get state(): EngineHealth {
    return this.health
  }

  private setHealth(state: EngineHealth, info: { crashCount?: number; lastError?: string } = {}): void {
    this.health = state
    this.lastError = info.lastError
    this.emit('health', state, { crashCount: this.crashCountForTask, ...info })
  }

  /** 发起分析；同任务崩溃自动重启续扫（F6 §5），返回 jobId */
  start(projectRoot: string, options: AnalyzeTaskOptions = {}): string {
    const jobId = `job-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    this.currentJobId = jobId
    this.currentRoot = projectRoot
    this.lastProjectRoot = projectRoot
    this.currentOptions = options
    this.crashCountForTask = 0
    this.cancelled = false
    this.spawn(jobId)
    return jobId
  }

  cancel(): { ok: boolean; cancelled: boolean } {
    if (!this.worker || !this.currentJobId) return { ok: true, cancelled: false }
    this.cancelled = true
    this.terminateWorker()
    return { ok: true, cancelled: true }
  }

  private spawn(jobId: string): void {
    // worker 入口为 vite 构建产物（dist-electron/workers/analyzer.worker.js）；
    // 开发态经 vite-plugin-electron 的多入口编译同路径产出
    this.worker = new Worker(this.workerEntry, {
      workerData: {},
      stdout: true,
      stderr: true,
    })
    this.setHealth('normal')

    // 任务消息必须在 spawn 后立即下发（F6：worker 收到 analyze 指令才开始）
    this.worker.postMessage({
      type: 'analyze',
      jobId,
      projectRoot: this.currentRoot,
      options: this.currentOptions ?? {},
    })

    this.worker.on('message', (msg: { type: string; jobId?: string; progress?: AnalyzeProgress; result?: AnalyzeResult; error?: string }) => {
      if (msg.type === 'progress' && msg.jobId === this.currentJobId && msg.progress) {
        this.emit('progress', msg.jobId, msg.progress)
      } else if (msg.type === 'finished' && msg.jobId === this.currentJobId && msg.result) {
        const doneId = this.currentJobId
        this.cleanupWorker()
        this.crashCountForTask = 0
        this.currentJobId = null
        this.lastResult = msg.result
        if (doneId) this.emit('finished', doneId, msg.result)
      } else if (msg.type === 'failed') {
        this.lastError = msg.error
      }
    })

    this.worker.on('error', (err) => {
      this.lastError = err.message
    })

    this.worker.on('exit', (code) => {
      const wasCancelled = this.cancelled
      this.worker = null
      if (wasCancelled || this.currentJobId === null) return // 用户取消/已完成：按 F6 §8 不处理
      if (code === 0) return

      // F6 §5 崩溃状态机：退避重启 ×2 → 第 3 次熔断（同一任务计数）
      this.crashCountForTask += 1
      if (this.crashCountForTask >= MAX_AUTO_RETRY) {
        this.setHealth('breaker-open', { crashCount: this.crashCountForTask, lastError: this.lastError })
        return
      }
      this.setHealth('recovering', { crashCount: this.crashCountForTask, lastError: this.lastError })
      const backoff = BACKOFF_MS[Math.min(this.crashCountForTask - 1, BACKOFF_MS.length - 1)] ?? 1000
      setTimeout(() => {
        if (this.currentJobId && !this.cancelled) this.spawn(this.currentJobId)
      }, backoff)
    })
  }

  private terminateWorker(): void {
    try {
      this.worker?.terminate()
    } catch {
      // 已退出时忽略
    }
    this.worker = null
    this.currentJobId = null
  }

  private cleanupWorker(): void {
    this.worker = null
  }

  /** worker 脚本绝对路径（构建产物）注入 */
  static workerEntryPath(__dirname: string): string {
    return path.join(__dirname, '../workers/analyzer.worker.js')
  }
}
