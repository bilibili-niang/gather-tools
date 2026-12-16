/**
 * Cron API 客户端
 *
 * 定时任务系统管理接口
 * 来源：.docs/08-26/定时任务系统需求实现文档.md §7.2
 */

import { bridgeT, reqResolve } from '@pkg/utils'
import type { ResponseChain } from '@pkg/utils'
import request from '@/api/request'
import type { RequestPagination, PaginationData } from '@/api/request'

// ============ 类型定义 ============

export interface CronJob {
  id: string
  name: string
  type: string
  description: string | null
  schedule: string | null
  scheduleType: 'cron' | 'interval' | 'once'
  intervalValue: number | null
  intervalUnit: 'minute' | 'hour' | 'day' | null
  randomDelayMin: number
  randomDelayMax: number
  config: any
  enabled: boolean
  status: 'idle' | 'running' | 'paused' | 'error'
  lastRunAt: string | null
  lastRunStatus: string | null
  lastRunMessage: string | null
  nextRunAt: string | null
  runCount: number
  successCount: number
  failCount: number
  createdBy: string | null
  createdAt: string
  updatedAt: string
  /** 实时进度摘要（tmdbIngest 等覆写 getLiveProgress 的类型才有） */
  progress?: string | null
}

export interface CronLog {
  id: string
  jobId: string
  jobName: string | null
  jobType: string | null
  triggerType: 'scheduled' | 'manual' | null
  status: 'running' | 'success' | 'failed' | 'timeout' | null
  message: string | null
  errorMessage: string | null
  result: any
  duration: number | null
  startedAt: string | null
  finishedAt: string | null
  createdAt: string
}

export interface JobType {
  type: string
  name: string
  description: string
  configSchema: {
    fields: ConfigField[]
  }
}

export interface ConfigField {
  key: string
  label: string
  type: 'string' | 'number' | 'boolean' | 'select' | 'textarea'
  default?: any
  required?: boolean
  min?: number
  max?: number
  options?: Array<{ value: any; label: string }>
  multiple?: boolean
  placeholder?: string
}

export interface JobStats {
  totalRuns: number
  successRuns: number
  failRuns: number
  successRate: number
  avgDuration: number
  totalLinks: number
  dailyStats: Array<{
    date: string
    runs: number
    success: number
    fail: number
    links: number
  }>
}

export interface CronConfig {
  enabled: boolean
  timezone: string
  maxConcurrentJobs: number
  logRetentionDays: number
  defaultRandomDelay: {
    min: number
    max: number
  }
}

export interface CronJobFormData {
  name?: string
  description?: string
  schedule?: string
  scheduleType?: 'cron' | 'interval' | 'once'
  intervalValue?: number
  intervalUnit?: 'minute' | 'hour' | 'day'
  randomDelayMin?: number
  randomDelayMax?: number
  config?: any
  enabled?: boolean
}

export interface JobListParams extends Partial<RequestPagination> {
  status?: string
  type?: string
  keyword?: string
}

export interface JobLogParams extends Partial<RequestPagination> {
  status?: string
}

export interface JobStatsParams {
  startDate?: string
  endDate?: string
}

// ============ 任务管理 API ============

export const listCronJobs = (params: JobListParams): Promise<ResponseChain<PaginationData<CronJob>> | null> =>
  reqResolve(request.get('/api/cron/jobs', { params })).reqToast({ showSuccess: false, errorMsg: bridgeT('api.cron.listFail', '获取任务列表失败') })

export const getCronJob = (id: string): Promise<ResponseChain<CronJob> | null> =>
  reqResolve(request.get(`/api/cron/jobs/${id}`)).reqToast({ showSuccess: false, errorMsg: bridgeT('api.cron.detailFail', '获取任务详情失败') })

export const createCronJob = (data: CronJobFormData): Promise<ResponseChain<CronJob> | null> =>
  reqResolve(request.post('/api/cron/jobs', data)).reqToast({ successMsg: bridgeT('api.cron.createOk', '创建任务成功'), errorMsg: bridgeT('api.cron.createFail', '创建任务失败') })

export const updateCronJob = (id: string, data: CronJobFormData): Promise<ResponseChain<CronJob> | null> =>
  reqResolve(request.put(`/api/cron/jobs/${id}`, data)).reqToast({ successMsg: bridgeT('api.cron.updateOk', '更新任务成功'), errorMsg: bridgeT('api.cron.updateFail', '更新任务失败') })

export const deleteCronJob = (id: string): Promise<ResponseChain<any> | null> =>
  reqResolve(request.delete(`/api/cron/jobs/${id}`)).reqToast({ successMsg: bridgeT('api.cron.deleteOk', '删除任务成功'), errorMsg: bridgeT('api.cron.deleteFail', '删除任务失败') })

export const startCronJob = (id: string): Promise<ResponseChain<CronJob> | null> =>
  reqResolve(request.post(`/api/cron/jobs/${id}/start`)).reqToast({ successMsg: bridgeT('api.cron.startOk', '任务已启动'), errorMsg: bridgeT('api.cron.startFail', '启动任务失败') })

export const stopCronJob = (id: string): Promise<ResponseChain<CronJob> | null> =>
  reqResolve(request.post(`/api/cron/jobs/${id}/stop`)).reqToast({ successMsg: bridgeT('api.cron.stopOk', '任务已停止'), errorMsg: bridgeT('api.cron.stopFail', '停止任务失败') })

export const executeCronJob = (id: string): Promise<ResponseChain<{ logId: string; status: string; jobId: string }> | null> =>
  reqResolve(request.post(`/api/cron/jobs/${id}/execute`)).reqToast({ successMsg: bridgeT('api.cron.triggerOk', '任务已触发执行，请在执行日志中查看进度'), errorMsg: bridgeT('api.cron.triggerFail', '触发任务执行失败') })

// ============ 日志 API ============

export const getCronJobLogs = (jobId: string, params: JobLogParams): Promise<ResponseChain<PaginationData<CronLog>> | null> =>
  reqResolve(request.get(`/api/cron/jobs/${jobId}/logs`, { params })).reqToast({ showSuccess: false, errorMsg: bridgeT('api.cron.logFail', '获取执行日志失败') })

// ============ 统计 API ============

export const getCronJobStats = (jobId: string, params?: JobStatsParams): Promise<ResponseChain<JobStats> | null> =>
  reqResolve(request.get(`/api/cron/jobs/${jobId}/stats`, { params })).reqToast({ showSuccess: false, errorMsg: bridgeT('api.cron.statsFail', '获取任务统计失败') })

// ============ 系统配置 API ============

export const getCronConfig = (): Promise<ResponseChain<CronConfig> | null> =>
  reqResolve(request.get('/api/cron/config')).reqToast({ showSuccess: false, errorMsg: bridgeT('api.cron.configFail', '获取调度配置失败') })

export const updateCronConfig = (data: Partial<CronConfig>): Promise<ResponseChain<CronConfig> | null> =>
  reqResolve(request.put('/api/cron/config', data)).reqToast({ successMsg: bridgeT('api.cron.configUpdateOk', '更新配置成功'), errorMsg: bridgeT('api.cron.configUpdateFail', '更新调度配置失败') })

// ============ 任务类型 API ============

export const getCronJobTypes = (): Promise<ResponseChain<JobType[]> | null> =>
  reqResolve(request.get('/api/cron/job-types')).reqToast({ showSuccess: false, errorMsg: bridgeT('api.cron.jobTypesFail', '获取任务类型失败') })
