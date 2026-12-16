/**
 * 定时任务管理 Service
 *
 * 职责：任务 CRUD（含调度规则校验）+ 调度器联动 + 系统配置
 * 来源：.docs/08-26/定时任务系统需求实现文档.md §6.1（审查修订：合并原稿 3 个 service）
 */
import CronJobRepository from '@/repository/CronJobRepository'
import CronConfigRepository from '@/repository/CronConfigRepository'
import { scheduler, toSchedulerJob } from '@/cron/scheduler'
import { jobRegistry } from '@/cron/jobs'
import { validateCronExpression } from '@/cron/cronParser'
import { BusinessError } from '@behind/utils'
import { Op } from 'sequelize'

/** Sequelize 模型实例 → 纯对象（实例字段 getter 在原型上，直接展开会得到 undefined——曾致调度器收到 type/name 全 undefined 的任务快照） */
const toPlain = (row: any): any => (row && typeof row.get === 'function' ? row.get({ plain: true }) : row)

export interface ListCronJobQuery {
  current?: number
  size?: number
  status?: string
  type?: string
  keyword?: string
}

export interface CreateCronJobInput {
  name: string
  type: string
  description?: string
  schedule?: string
  scheduleType?: string
  intervalValue?: number
  intervalUnit?: string
  randomDelayMin?: number
  randomDelayMax?: number
  config?: any
  enabled?: boolean
}

export interface CronSystemConfig {
  enabled: boolean
  timezone: string
  maxConcurrentJobs: number
  logRetentionDays: number
  defaultRandomDelay: { min: number; max: number }
}

const CONFIG_KEY = 'system'

const DEFAULT_SYSTEM_CONFIG: CronSystemConfig = {
  enabled: true,
  timezone: 'Asia/Shanghai',
  maxConcurrentJobs: 3,
  logRetentionDays: 90,
  defaultRandomDelay: { min: 240, max: 360 }
}

export default class CronService {
  private jobRepo = new CronJobRepository()
  private configRepo = new CronConfigRepository()

  /**
   * 只有 worker 进程可以建 timer。API 进程默认 api 角色，CRUD 只落库，
   * 由 worker 每 60s reload 从 DB 增量同步，避免 API 重复跑 cron/采集。
   */
  private get schedulingEnabled(): boolean {
    return process.env.PROCESS_ROLE === 'worker'
  }

  /** 校验调度规则（cron 合法性 / interval 必填 / once 时间格式）与任务配置 */
  private validateInput(data: CreateCronJobInput): void {
    if (!jobRegistry[data.type]) {
      throw new BusinessError(`未知的任务类型: ${data.type}`, 400)
    }

    const scheduleType = data.scheduleType || 'cron'

    if (scheduleType === 'cron') {
      if (!data.schedule || !validateCronExpression(data.schedule)) {
        throw new BusinessError('cron 表达式无效（需 5 字段，如 "0 */4 * * *"）', 400)
      }
    } else if (scheduleType === 'interval') {
      const unit = data.intervalUnit || 'minute'
      if (!['minute', 'hour', 'day'].includes(unit)) {
        throw new BusinessError('intervalUnit 必须是 minute/hour/day', 400)
      }
      if (!data.intervalValue || data.intervalValue < 1) {
        throw new BusinessError('intervalValue 必须大于 0', 400)
      }
    } else if (scheduleType === 'once') {
      if (!data.schedule || Number.isNaN(new Date(data.schedule).getTime())) {
        throw new BusinessError('once 类型 schedule 必须是合法的时间字符串（ISO 格式）', 400)
      }
    } else {
      throw new BusinessError('scheduleType 必须是 cron/interval/once', 400)
    }

    if ((data.randomDelayMin ?? 0) < 0 || (data.randomDelayMax ?? 0) < 0) {
      throw new BusinessError('随机延迟不能为负数', 400)
    }

    // 任务配置按 job 的 configSchema 校验
    const JobClass = jobRegistry[data.type]
    const validation = new JobClass().validateConfig(data.config || {})
    if (!validation.valid) {
      throw new BusinessError(`任务配置无效: ${validation.errors.join('；')}`, 400)
    }
  }

  async list(query: ListCronJobQuery) {
    const where: any = {}
    if (query.status) where.status = query.status
    if (query.type) where.type = query.type
    if (query.keyword?.trim()) where.name = { [Op.like]: `%${query.keyword.trim()}%` }
    return this.jobRepo.paginate(
      { current: query.current || 1, size: query.size || 20 },
      { where, order: [['createdAt', 'DESC']] }
    )
  }

  async getById(id: string) {
    const job = await this.jobRepo.findById(id)
    if (!job) throw new BusinessError('任务不存在', 404)
    return job
  }

  async create(userId: string, data: CreateCronJobInput) {
    this.validateInput(data)
    const job = await this.jobRepo.create({
      name: data.name,
      type: data.type,
      description: data.description ?? null,
      schedule: data.schedule ?? null,
      scheduleType: data.scheduleType || 'cron',
      intervalValue: data.intervalValue ?? null,
      intervalUnit: data.intervalUnit ?? null,
      randomDelayMin: data.randomDelayMin ?? 0,
      randomDelayMax: data.randomDelayMax ?? 0,
      config: data.config || {},
      enabled: data.enabled ?? true,
      createdBy: userId
    } as any)

    if ((job as any).enabled && this.schedulingEnabled) {
      await scheduler.startJob(toSchedulerJob(toPlain(job)))
    }
    return job
  }

  async update(id: string, data: Partial<CreateCronJobInput>) {
    const existing: any = await this.getById(id)
    if (existing.status === 'running') {
      throw new BusinessError('任务正在执行中，请稍后再修改', 400)
    }

    const merged: CreateCronJobInput = {
      name: data.name ?? existing.name,
      type: existing.type,
      description: data.description ?? existing.description ?? undefined,
      schedule: data.schedule ?? existing.schedule ?? undefined,
      scheduleType: (data.scheduleType ?? existing.scheduleType) as string,
      intervalValue: data.intervalValue ?? existing.intervalValue ?? undefined,
      intervalUnit: data.intervalUnit ?? existing.intervalUnit ?? undefined,
      randomDelayMin: data.randomDelayMin ?? existing.randomDelayMin ?? 0,
      randomDelayMax: data.randomDelayMax ?? existing.randomDelayMax ?? 0,
      config: data.config ?? existing.config ?? {},
      enabled: data.enabled ?? existing.enabled
    }
    // 类型不允许修改（不同任务的 configSchema 不同）
    this.validateInput(merged)

    await this.jobRepo.update(id, {
      name: merged.name,
      description: merged.description ?? null,
      schedule: merged.schedule ?? null,
      scheduleType: merged.scheduleType,
      intervalValue: merged.intervalValue ?? null,
      intervalUnit: merged.intervalUnit ?? null,
      randomDelayMin: merged.randomDelayMin,
      randomDelayMax: merged.randomDelayMax,
      config: merged.config,
      // enabled 必须落库：服务重启调度器从 DB 恢复，漏写则「启用」只在当前进程内存生效，
      // 重启后任务静默失活（2026-10-12 启用 resupply 时抓现行）
      enabled: merged.enabled
    })

    // enabled 或调度规则变化 → 重排；停用 → 停止。API 进程只写库，等 worker reload 生效。
    if (this.schedulingEnabled) {
      if (merged.enabled) {
        await scheduler.startJob(toSchedulerJob({ ...toPlain(existing), ...merged }))
      } else {
        scheduler.stopJob(id)
      }
    }
    return this.getById(id)
  }

  async remove(id: string) {
    await this.getById(id)
    await this.jobRepo.deleteById(id)
    if (this.schedulingEnabled) scheduler.stopJob(id)
  }

  async start(id: string) {
    const job: any = await this.getById(id)
    await this.jobRepo.update(id, { enabled: true, status: 'idle' })
    if (this.schedulingEnabled) {
      await scheduler.startJob(toSchedulerJob({ ...toPlain(job), enabled: true, status: 'idle' }))
    }
    return this.getById(id)
  }

  async stop(id: string) {
    await this.getById(id)
    await this.jobRepo.update(id, { enabled: false, status: 'paused' })
    if (this.schedulingEnabled) scheduler.stopJob(id)
    return this.getById(id)
  }

  /**
   * 手动触发执行：创建日志后立即返回 logId，执行在后台进行
   */
  async execute(id: string) {
    const job: any = await this.getById(id)
    // 手动触发是管理员显式动作，仍允许在 API 进程直接执行；定时触发只在 worker。
    const { logId } = await scheduler.executeJob(toSchedulerJob(job), 'manual', true)
    return { logId, status: 'running' as const, jobId: id }
  }

  // ========== 系统配置 ==========

  async getSystemConfig(): Promise<CronSystemConfig> {
    return this.configRepo.getJson<CronSystemConfig>(CONFIG_KEY, DEFAULT_SYSTEM_CONFIG)
  }

  async updateSystemConfig(data: Partial<CronSystemConfig>): Promise<CronSystemConfig> {
    const current = await this.getSystemConfig()
    const next: CronSystemConfig = {
      enabled: data.enabled ?? current.enabled,
      timezone: data.timezone ?? current.timezone,
      maxConcurrentJobs: data.maxConcurrentJobs ?? current.maxConcurrentJobs,
      logRetentionDays: data.logRetentionDays ?? current.logRetentionDays,
      defaultRandomDelay: data.defaultRandomDelay ?? current.defaultRandomDelay
    }
    await this.configRepo.setJson(CONFIG_KEY, next, '定时任务系统配置')
    return next
  }
}
