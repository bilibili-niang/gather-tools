/**
 * 定时任务模块类型定义
 *
 * 来源：.docs/08-26/定时任务系统需求实现文档.md §6.2.1
 */

export interface JobContext {
  logId: string
  jobId: string
  triggerType: 'scheduled' | 'manual'
}

export interface JobResult {
  success: boolean
  message: string
  data?: any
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

export interface ConfigSchema {
  fields: ConfigField[]
}

/** 调度类型 */
export type ScheduleType = 'cron' | 'interval' | 'once'

/** 间隔单位 */
export type IntervalUnit = 'minute' | 'hour' | 'day'

/** 任务状态 */
export type JobStatus = 'idle' | 'running' | 'paused' | 'error'

/** 日志状态 */
export type LogStatus = 'running' | 'success' | 'failed' | 'timeout'

/** 触发类型 */
export type TriggerType = 'scheduled' | 'manual'

/** 调度器视角的任务快照 */
export interface SchedulerJob {
  id: string
  name: string
  type: string
  schedule: string | null
  scheduleType: ScheduleType
  intervalValue?: number | null
  intervalUnit?: IntervalUnit | null
  randomDelayMin: number
  randomDelayMax: number
  config: any
  enabled: boolean
}
