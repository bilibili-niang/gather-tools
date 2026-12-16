import { z } from 'koa-swagger-decorator'
import { commonResponse } from '@/controller/common'

/**
 * 定时任务模块 DTO 定义
 *
 * 来源：.docs/08-26/定时任务系统需求实现文档.md §5
 *
 * 涵盖：
 * - GET/POST  /cron/jobs                任务列表 / 创建任务
 * - GET/PUT/DEL /cron/jobs/:id          任务详情 / 更新 / 删除
 * - POST      /cron/jobs/:id/start|stop|execute
 * - GET       /cron/jobs/:id/logs|stats
 * - GET/PUT   /cron/config              系统配置
 * - GET       /cron/job-types           任务类型列表
 */

// ===== Request Schemas =====

export const CreateJobReq = z.object({
  name: z.string().min(1).max(100).describe('任务名称'),
  type: z.string().min(1).describe('任务类型（panCrawl/seoPush/dataClean/shareMaintain）'),
  description: z.string().optional().describe('任务描述'),
  schedule: z.string().optional().describe('cron 表达式（scheduleType=cron）或 ISO 时间（once）'),
  scheduleType: z.enum(['cron', 'interval', 'once']).default('cron').describe('调度类型'),
  intervalValue: z.coerce.number().int().min(1).optional().describe('间隔值（scheduleType=interval 必填）'),
  intervalUnit: z.enum(['minute', 'hour', 'day']).optional().describe('间隔单位'),
  randomDelayMin: z.coerce.number().int().min(0).default(0).describe('最小随机延迟（分钟）'),
  randomDelayMax: z.coerce.number().int().min(0).default(0).describe('最大随机延迟（分钟）'),
  config: z.any().optional().describe('任务配置（按任务类型的 configSchema）'),
  enabled: z.boolean().default(true).describe('是否启用')
})

export const UpdateJobReq = CreateJobReq.partial().omit({ type: true })

export const UpdateConfigReq = z.object({
  enabled: z.boolean().optional(),
  timezone: z.string().optional(),
  maxConcurrentJobs: z.coerce.number().int().min(1).optional(),
  logRetentionDays: z.coerce.number().int().min(1).max(365).optional(),
  defaultRandomDelay: z.object({
    min: z.coerce.number().int().min(0),
    max: z.coerce.number().int().min(0)
  }).optional()
})

// ===== Response Schemas =====

const JobItem = z.object({
  id: z.string().describe('任务 ID'),
  name: z.string().describe('任务名称'),
  type: z.string().describe('任务类型'),
  description: z.string().nullable().describe('任务描述'),
  schedule: z.string().nullable().describe('cron 表达式或 ISO 时间'),
  scheduleType: z.string().describe('调度类型：cron/interval/once'),
  intervalValue: z.number().int().nullable().describe('间隔值'),
  intervalUnit: z.string().nullable().describe('间隔单位'),
  randomDelayMin: z.number().int().describe('最小随机延迟（分钟）'),
  randomDelayMax: z.number().int().describe('最大随机延迟（分钟）'),
  config: z.any().nullable().describe('任务配置'),
  enabled: z.boolean().describe('是否启用'),
  status: z.string().describe('状态：idle/running/paused/error'),
  lastRunAt: z.string().nullable().describe('上次执行时间'),
  lastRunStatus: z.string().nullable().describe('上次执行状态'),
  lastRunMessage: z.string().nullable().describe('上次执行消息'),
  nextRunAt: z.string().nullable().describe('下次执行时间'),
  runCount: z.number().int().describe('总执行次数'),
  successCount: z.number().int().describe('成功次数'),
  failCount: z.number().int().describe('失败次数'),
  createdBy: z.string().nullable().describe('创建者'),
  createdAt: z.string().describe('创建时间'),
  updatedAt: z.string().describe('更新时间'),
  progress: z.string().nullable().optional().describe('实时进度摘要（覆写 getLiveProgress 的任务类型才有，如 tmdbIngest）')
})

const LogItem = z.object({
  id: z.string().describe('日志 ID'),
  jobId: z.string().describe('任务 ID'),
  jobName: z.string().nullable().describe('任务名称（冗余）'),
  jobType: z.string().nullable().describe('任务类型（冗余）'),
  triggerType: z.string().nullable().describe('触发类型：scheduled/manual'),
  status: z.string().nullable().describe('状态：running/success/failed/timeout'),
  message: z.string().nullable().describe('执行消息'),
  errorMessage: z.string().nullable().describe('错误信息'),
  result: z.any().nullable().describe('执行结果'),
  duration: z.number().int().nullable().describe('执行时长（秒）'),
  startedAt: z.string().nullable().describe('开始时间'),
  finishedAt: z.string().nullable().describe('结束时间'),
  createdAt: z.string().describe('日志创建时间')
})

export const JobListRes = commonResponse({
  data: z.object({
    records: z.array(JobItem).describe('任务列表'),
    total: z.number().int().describe('总条数'),
    current: z.number().int().describe('当前页'),
    size: z.number().int().describe('每页条数'),
    pages: z.number().int().describe('总页数')
  })
})

export const JobDetailRes = commonResponse({ data: JobItem })
export const CreateJobRes = commonResponse({ data: JobItem })
export const UpdateJobRes = commonResponse({ data: JobItem })
export const DeleteJobRes = commonResponse({ data: z.null() })
export const StartJobRes = commonResponse({ data: JobItem })
export const StopJobRes = commonResponse({ data: JobItem })

export const ExecuteJobRes = commonResponse({
  data: z.object({
    logId: z.string().describe('执行日志 ID（可凭此查询执行进度）'),
    status: z.string().describe('执行状态（running）'),
    jobId: z.string().describe('任务 ID')
  })
})

export const JobLogListRes = commonResponse({
  data: z.object({
    records: z.array(LogItem).describe('执行日志列表'),
    total: z.number().int().describe('总条数'),
    current: z.number().int().describe('当前页'),
    size: z.number().int().describe('每页条数'),
    pages: z.number().int().describe('总页数')
  })
})

export const JobStatsRes = commonResponse({
  data: z.object({
    totalRuns: z.number().int().describe('总执行次数'),
    successRuns: z.number().int().describe('成功次数'),
    failRuns: z.number().int().describe('失败次数'),
    successRate: z.number().describe('成功率（百分比）'),
    avgDuration: z.number().int().describe('平均耗时（秒）'),
    totalLinks: z.number().int().describe('累计提取链接数（panCrawl 类任务）'),
    dailyStats: z.array(z.object({
      date: z.string().describe('日期（YYYY-MM-DD）'),
      runs: z.number().int().describe('执行次数'),
      success: z.number().int().describe('成功次数'),
      fail: z.number().int().describe('失败次数'),
      links: z.number().int().describe('提取链接数')
    })).describe('按天统计')
  })
})

export const CronConfigRes = commonResponse({
  data: z.object({
    enabled: z.boolean().describe('系统总开关'),
    timezone: z.string().describe('时区'),
    maxConcurrentJobs: z.number().int().describe('最大并发任务数'),
    logRetentionDays: z.number().int().describe('日志保留天数'),
    defaultRandomDelay: z.object({
      min: z.number().int().describe('默认最小随机延迟（分钟）'),
      max: z.number().int().describe('默认最大随机延迟（分钟）')
    })
  })
})

export const JobTypesRes = commonResponse({
  data: z.array(z.object({
    type: z.string().describe('类型标识'),
    name: z.string().describe('类型名称'),
    description: z.string().describe('类型说明'),
    configSchema: z.any().describe('配置表单 Schema（fields 数组驱动前端动态表单）')
  }))
})
