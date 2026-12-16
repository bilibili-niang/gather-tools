/**
 * 调度器核心（setTimeout 驱动 + DB 状态落库）
 *
 * 来源：.docs/08-26/定时任务系统需求实现文档.md §6.2.3（审查修订版，修正点见文件底部注释块）
 *
 * 设计：
 * - 每个 job 一个 setTimeout，到点执行后重排（scheduleNext）
 * - cron 表达式用自研 cronParser 计算 nextRun；interval 固定间隔；once 执行后停排
 * - 随机延迟：nextRun 之上叠加 [randomDelayMin, randomDelayMax] 分钟抖动
 * - 执行统计走 DB 原子自增；状态/日志全落库，服务重启后从 DB 恢复调度
 */
import { info as logInfo, error as logError, detailOnlyLogger } from '@/config/log4j'
import { logCron } from '@/service/Cron/CronLogger'
import { getNextRun } from './cronParser'
import { resolveResumeAction } from './resumePlan'
import { jobRegistry } from './jobs'
import type { BaseJob } from './jobs'
import type { JobContext, SchedulerJob, TriggerType } from './types'
import CronJobRepository from '@/repository/CronJobRepository'
import CronLogRepository from '@/repository/CronLogRepository'
import { v4 as uuidv4 } from 'uuid'

const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

export class Scheduler {
  private timers = new Map<string, NodeJS.Timeout>()
  private jobImpls = new Map<string, BaseJob>()
  private jobRepo = new CronJobRepository()
  private logRepo = new CronLogRepository()

  constructor() {
    for (const [type, JobClass] of Object.entries(jobRegistry)) {
      this.jobImpls.set(type, new JobClass())
    }
  }

  getJobImpl(type: string): BaseJob | null {
    return this.jobImpls.get(type) || null
  }

  /** 初始化：从 DB 加载所有启用任务并调度（重启恢复入口） */
  async init(): Promise<void> {
    detailOnlyLogger.trace('[Scheduler] 初始化调度器')
    // 僵死 running 先清零：进程重启后 status='running' 必为僵死，不清理会让
    // 补跑在 executeJob 的 running 重入防护处被 skip（main.ts「启动爬取」段也调过
    // resetRunning，但 startCrons 不 await 与之并发，此处在补跑前同步清一遍保序）
    const resetCount = await this.jobRepo.resetRunning()
    if (resetCount > 0) {
      logInfo(`[Scheduler] 重启恢复：重置 ${resetCount} 个僵死 running 任务为 idle`)
    }
    const jobs = await this.jobRepo.findAllEnabled()
    for (const job of jobs) {
      await this.resumeJob(toSchedulerJob(job as any), (job as any).nextRunAt)
    }
    detailOnlyLogger.trace(`[Scheduler] 初始化完成，已加载 ${jobs.length} 个任务`)
  }

  /**
   * 重启恢复（init 专用）：优先沿用 DB 已存的 nextRunAt 重建 timer。
   *
   * 背景（2026-10-10 夜间审计）：startJob 对 interval 型一律 now+interval 重算——
   * 部署重启间隔小于任务 interval 时（如 24h 任务的连续发版），到点时刻被无限顺延，
   * 任务永不执行（seoPush / dataClean / shareHealth / quarkKeepAlive 因此停摆 13 天）。
   *
   * 决策表见 resolveResumeAction：
   *   - nextRunAt 在未来 → 按原时刻重建 timer（interval 不再被重启顺延，cron 日历点不变）
   *   - nextRunAt 已过期 → 到点撞上停机/重启窗口，立即补跑一次再由 scheduleNext 重排
   *     （startJob 注释「重启/长期停机立即补跑」的设计意图——cron 型因恒算未来日历点
   *     使该分支不可达，此处统一落地）
   *   - nextRunAt 为空 → 回落 startJob 重算（首次 seed / once 执行完清空 / once 重启语义）
   *
   * 不复用 startJob 供 create/update/start 的原因：那些场景配置可能刚被修改，
   * 必须按新 schedule 重算，沿用 DB nextRunAt 反而错误。
   */
  async resumeJob(job: SchedulerJob, dbNextRunAt: Date | string | null): Promise<void> {
    this.stopJob(job.id)

    if (!this.jobImpls.has(job.type)) {
      logError(`[Scheduler] 未知的任务类型: ${job.type}，任务 ${job.name}(${job.id}) 未调度`)
      return
    }

    const action = resolveResumeAction(dbNextRunAt, Date.now())
    if (action === 'timer') {
      this.setTimer(job, new Date(dbNextRunAt as string | Date))
      return
    }
    if (action === 'catch-up') {
      logInfo(`[Scheduler] 任务 ${job.name}(${job.id}) 的到点时刻已过期（停机/重启窗口错过），立即补跑`)
      void this.executeJob(job, 'scheduled').finally(() => this.scheduleNext(job))
      return
    }
    await this.startJob(job)
  }

  /**
   * 增量重载（worker 专用）：不执行 resetRunning，避免把本进程正在跑的任务误判为僵死。
   * API 进程只写 cron_job 不建 timer；worker 每 60s 按 DB 最新 enabled/nextRunAt 重建 timer。
   */
  async reload(): Promise<void> {
    this.stopAll()
    const jobs = await this.jobRepo.findAllEnabled()
    for (const job of jobs) {
      await this.resumeJob(toSchedulerJob(job as any), (job as any).nextRunAt)
    }
    logInfo(`[Scheduler] reload 完成，当前启用任务 ${jobs.length} 个`)
  }

  /** 停止全部调度 */
  stopAll(): void {
    for (const [, timer] of this.timers) {
      clearTimeout(timer)
    }
    this.timers.clear()
    detailOnlyLogger.trace('[Scheduler] 已停止全部任务调度')
  }

  /** 启动/重启某个任务的调度（不立即执行，除非 nextRun 已过期） */
  async startJob(job: SchedulerJob): Promise<void> {
    this.stopJob(job.id)

    if (!this.jobImpls.has(job.type)) {
      logError(`[Scheduler] 未知的任务类型: ${job.type}，任务 ${job.name}(${job.id}) 未调度`)
      return
    }

    const nextRun = this.calculateNextRun(job)
    if (!nextRun) {
      logError(`[Scheduler] 任务 ${job.name}(${job.id}) 无法计算下次执行时间（schedule=${job.schedule}），未调度`)
      return
    }

    const delay = nextRun.getTime() - Date.now()

    if (delay <= 0) {
      // nextRun 已过期（服务重启/长期停机）：立即补跑一次再重排
      void this.executeJob(job, 'scheduled').finally(() => this.scheduleNext(job))
    } else {
      this.setTimer(job, nextRun)
    }
  }

  /** 停止某个任务的调度 */
  stopJob(jobId: string): void {
    const timer = this.timers.get(jobId)
    if (timer) {
      clearTimeout(timer)
      this.timers.delete(jobId)
    }
  }

  /** 设置到点执行的 timer */
  private setTimer(job: SchedulerJob, nextRun: Date): void {
    const targetMs = nextRun.getTime()
    const timer = setTimeout(() => {
      // Node setTimeout delay 上限 2^31-1ms（约 24.8 天），超长 interval 到点重排继续等，防止溢出立即触发成风暴
      if (Date.now() < targetMs - 1000) {
        this.setTimer(job, nextRun)
        return
      }
      void this.executeJob(job, 'scheduled').finally(() => this.scheduleNext(job))
    }, Math.min(Math.max(targetMs - Date.now(), 0), 2147483647))
    timer.unref?.()
    this.timers.set(job.id, timer)
    void this.jobRepo.updateNextRunAt(job.id, nextRun)
  }

  /**
   * 执行完成后重排下次；once 类型执行完即停
   *
   * 重排前从 DB 重读任务定义：执行期间任务可能被编辑/停用（编辑会走 startJob 重排并
   * 清掉 timer，此处的重排需要用最新定义兜底，避免旧 schedule 顶替新配置）。
   */
  private async scheduleNext(job: SchedulerJob): Promise<void> {
    this.stopJob(job.id)

    if (job.scheduleType === 'once') {
      void this.jobRepo.updateNextRunAt(job.id, null as any)
      detailOnlyLogger.trace(`[Scheduler] 单次任务 ${job.name}(${job.id}) 执行完毕，不再调度`)
      return
    }

    const fresh: any = await this.jobRepo.findById(job.id)
    if (!fresh || !fresh.enabled) {
      detailOnlyLogger.trace(`[Scheduler] 任务 ${job.name}(${job.id}) 已删除或停用，不再重排`)
      return
    }
    const effective = toSchedulerJob(fresh)

    const nextRun = this.calculateNextRun(effective)
    if (!nextRun) {
      logError(`[Scheduler] 任务 ${job.name}(${job.id}) 重排失败（schedule=${job.schedule}）`)
      return
    }
    this.setTimer(effective, nextRun)
    detailOnlyLogger.trace(`[Scheduler] 任务 ${job.name} 已重排，下次执行: ${nextRun.toISOString()}`)
  }

  /**
   * 执行任务（定时与手动统一入口，日志在此创建，避免重复记录）
   *
   * 注意：执行前从 DB 重读任务定义 —— timer 闭包捕获的是调度时的快照，
   * 任务被编辑后到期执行必须用最新 config（热更新，无需重启服务）。
   *
   * @param fireAndForget true 时创建日志后立即返回（手动触发用，不阻塞 HTTP 响应）；
   *                      false 时等待执行完成（定时调度用，完成后才重排）
   */
  async executeJob(job: SchedulerJob, triggerType: TriggerType, fireAndForget = false): Promise<{ logId: string }> {
    detailOnlyLogger.trace(`[Scheduler.executeJob] 被调用: jobId=${job.id}, triggerType=${triggerType}, fireAndForget=${fireAndForget}`)
    detailOnlyLogger.trace(`[Scheduler.executeJob] 调用栈: ${new Error().stack?.split('\n').slice(1, 4).join(' <- ')}`)

    const fresh: any = await this.jobRepo.findById(job.id)
    if (!fresh) {
      detailOnlyLogger.trace(`[Scheduler] 任务 ${job.id} 已不存在，跳过执行`)
      await logCron({ jobId: job.id, jobName: '未知', jobType: 'unknown', triggerType, level: 'skip', message: '任务已不存在' })
      return { logId: '' }
    }
    if (!fresh.enabled && triggerType === 'scheduled') {
      detailOnlyLogger.trace(`[Scheduler] 任务 ${fresh.name}(${job.id}) 已停用，跳过定时执行`)
      await logCron({ jobId: fresh.id, jobName: fresh.name, jobType: fresh.type, triggerType, level: 'skip', message: '任务已停用，跳过定时执行' })
      return { logId: '' }
    }
    const effectiveJob = toSchedulerJob(fresh)

    const jobImpl = this.jobImpls.get(effectiveJob.type)
    if (!jobImpl) {
      throw new Error(`未知的任务类型: ${effectiveJob.type}`)
    }

    // 并发重入防护：任务仍在 running 则跳过本次触发
    if (fresh.status === 'running') {
      detailOnlyLogger.trace(`[Scheduler] 任务 ${effectiveJob.name}(${job.id}) 正在执行中，跳过本次 ${triggerType} 触发`)
      await logCron({ jobId: effectiveJob.id, jobName: effectiveJob.name, jobType: effectiveJob.type, triggerType, level: 'skip', message: `任务正在执行中，跳过本次 ${triggerType} 触发` })
      return { logId: '' }
    }

    // 配置校验
    const validation = jobImpl.validateConfig(effectiveJob.config)
    if (!validation.valid) {
      throw new Error(`任务配置无效: ${validation.errors.join('；')}`)
    }

    // 创建执行日志 + 更新任务状态
    const logId = uuidv4().replace(/-/g, '')
    await this.logRepo.create({
      id: logId,
      jobId: effectiveJob.id,
      jobName: effectiveJob.name,
      jobType: effectiveJob.type,
      triggerType,
      status: 'running',
      startedAt: new Date()
    } as any)
    await this.jobRepo.updateStatus(effectiveJob.id, 'running')

    // 输出到 cron.log 文件
    await logCron({
      jobId: effectiveJob.id,
      jobName: effectiveJob.name,
      jobType: effectiveJob.type,
      triggerType,
      level: 'start',
      message: '开始执行'
    })

    if (fireAndForget) {
      void this.runJobBody(jobImpl, effectiveJob, triggerType, logId)
      return { logId }
    }
    await this.runJobBody(jobImpl, effectiveJob, triggerType, logId)
    return { logId }
  }

  /** 任务执行主体（preCheck → execute → postProcess → 落库收尾） */
  private async runJobBody(jobImpl: BaseJob, job: SchedulerJob, triggerType: TriggerType, logId: string): Promise<void> {
    const startTime = Date.now()
    const context: JobContext = { logId, jobId: job.id, triggerType }

    try {
      // 前置检查不过 → 视为成功跳过
      const pass = await jobImpl.preCheck(job.config)
      if (!pass) {
        const message = '前置检查未通过，跳过本次执行'
        await this.finishExecution(job, logId, 'success', message, null, undefined, startTime)
        await logCron({
          jobId: job.id,
          jobName: job.name,
          jobType: job.type,
          triggerType,
          level: 'skip',
          message
        })
        return
      }

      const result = await jobImpl.execute(job.config, context)
      await jobImpl.postProcess(result).catch(err => logError(`[Scheduler] 任务 ${job.name} postProcess 失败:`, err))

      const duration = Math.floor((Date.now() - startTime) / 1000)
      await this.finishExecution(
        job,
        logId,
        result.success ? 'success' : 'failed',
        result.message,
        result.success ? null : (result.data?.errorMessage || result.message),
        result.data,
        startTime
      )

      // 输出到 cron.log 文件
      await logCron({
        jobId: job.id,
        jobName: job.name,
        jobType: job.type,
        triggerType,
        level: result.success ? 'success' : 'failed',
        message: result.message,
        data: result.data,
        duration,
        error: result.success ? undefined : (result.data?.errorMessage || result.message)
      })

      detailOnlyLogger.trace(`[Scheduler] 任务 ${job.name} 执行${result.success ? '成功' : '失败'}: ${result.message}`)
    } catch (error: any) {
      const message = error?.message || '未知错误'
      const duration = Math.floor((Date.now() - startTime) / 1000)
      await this.finishExecution(job, logId, 'failed', null, message, undefined, startTime)

      // 输出到 cron.log 文件
      await logCron({
        jobId: job.id,
        jobName: job.name,
        jobType: job.type,
        triggerType,
        level: 'failed',
        message: '执行异常',
        duration,
        error: message
      })

      logError(`[Scheduler] 任务 ${job.name} 执行失败: ${message}`)
    }
  }

  /** 收尾：更新日志 + 任务状态 + 原子自增统计 */
  private async finishExecution(
    job: SchedulerJob,
    logId: string,
    status: 'success' | 'failed',
    message: string | null,
    errorMessage: string | null,
    result: any,
    startTime: number
  ): Promise<void> {
    const duration = Math.floor((Date.now() - startTime) / 1000)

    await this.logRepo.update(logId, {
      status,
      message,
      errorMessage,
      result: result ?? null,
      duration,
      finishedAt: new Date()
    }).catch(err => logError(`[Scheduler] 更新执行日志失败: ${logId}`, err))

    await this.jobRepo.updateRunResult(job.id, {
      status: status === 'success' ? 'idle' : 'error',
      lastRunAt: new Date(),
      lastRunStatus: status,
      lastRunMessage: errorMessage || message || ''
    }).catch(err => logError(`[Scheduler] 更新任务状态失败: ${job.id}`, err))

    await this.jobRepo.incrementStats(job.id, {
      run: true,
      success: status === 'success',
      fail: status === 'failed'
    }).catch(err => logError(`[Scheduler] 更新执行统计失败: ${job.id}`, err))
  }

  /** 计算下次执行时间（含随机延迟） */
  private calculateNextRun(job: SchedulerJob): Date | null {
    let nextRun: Date

    if (job.scheduleType === 'cron') {
      if (!job.schedule) return null
      const next = getNextRun(job.schedule, new Date())
      if (!next) return null
      nextRun = next
    } else if (job.scheduleType === 'interval') {
      const intervalMs = this.calculateIntervalMs(job.intervalValue, job.intervalUnit)
      nextRun = new Date(Date.now() + intervalMs)
    } else {
      // once：schedule 存目标时刻（ISO 字符串），到点执行一次后由 scheduleNext 停排
      if (!job.schedule) return null
      const target = new Date(job.schedule)
      if (Number.isNaN(target.getTime())) return null
      nextRun = target
    }

    if (job.randomDelayMin > 0 || job.randomDelayMax > 0) {
      nextRun = new Date(nextRun.getTime() + this.getRandomDelay(job.randomDelayMin, job.randomDelayMax))
    }

    return nextRun
  }

  private calculateIntervalMs(value?: number | null, unit?: string | null): number {
    const v = Math.max(1, Number(value) || 1)
    switch (unit) {
      case 'hour':
        return v * HOUR
      case 'day':
        return v * DAY
      default:
        return v * MINUTE
    }
  }

  private getRandomDelay(minMinutes: number, maxMinutes: number): number {
    const min = Math.min(minMinutes, maxMinutes) * MINUTE
    const max = Math.max(minMinutes, maxMinutes) * MINUTE
    return Math.floor(Math.random() * (max - min + 1)) + min
  }
}

/** DB 模型行 → 调度器快照 */
export function toSchedulerJob(row: any): SchedulerJob {
  return {
    id: row.id,
    name: row.name,
    type: row.type,
    schedule: row.schedule ?? null,
    scheduleType: row.scheduleType,
    intervalValue: row.intervalValue ?? null,
    intervalUnit: row.intervalUnit ?? null,
    randomDelayMin: row.randomDelayMin || 0,
    randomDelayMax: row.randomDelayMax || 0,
    config: row.config ?? {},
    enabled: !!row.enabled
  }
}

export type { ResumeAction } from './resumePlan'

export const scheduler = new Scheduler()

/*
 * 审查修正对照（相对文档原稿）：
 * 1. 不引入 cron 依赖，nextRun 用自研 cronParser（原稿 import { CronJob } from 'cron'）
 * 2. executeJob 统一创建日志，手动触发不再由 controller 重复建日志
 * 3. runCount/successCount/failCount 走 DB 原子自增（原稿用内存快照 job.runCount + 1）
 * 4. running 状态并发重入防护（原稿缺失）
 * 5. 所有 DB 操作走 repository（原稿直接 seq.models.CronJob）
 * 6. timers 类型为 Map<string, NodeJS.Timeout>（原稿声明与实存类型不符）
 */
