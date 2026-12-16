/**
 * 工作流定时触发任务（v2 自动化，2026-10-20）
 *
 * 职责只有一个：到点调用 workflowService.run（source=cron），零业务逻辑——
 * 业务全部在工作流定义里（需求 .docs/10-20/工作流自动化扩展需求.md §6）。
 * 互斥内聚在 service：同定义有 running 未结束则返回 skipped，job 记日志不报错。
 */
import { BaseJob } from './base.job'
import type { JobContext, JobResult, ConfigSchema } from '../types'
import { workflowService } from '@/service/Workflow/WorkflowService'

export interface WorkflowTriggerConfig {
  /** 要触发的工作流定义 id */
  definitionId: number
}

export class WorkflowTriggerJob extends BaseJob {
  name = '工作流定时触发'
  type = 'workflowTrigger'
  description = '到点触发指定工作流（自动触发带互斥：上一轮未结束则跳过本次）；业务逻辑全在工作流定义里维护'

  getConfigSchema(): ConfigSchema {
    return {
      fields: [
        { key: 'definitionId', label: '工作流定义 id', type: 'number', required: true, placeholder: '工作流编排页列表里的数字 id' }
      ]
    }
  }

  async execute(config: WorkflowTriggerConfig, context: JobContext): Promise<JobResult> {
    void context
    const definitionId = Number(config?.definitionId)
    if (!Number.isInteger(definitionId) || definitionId <= 0) {
      return { success: false, message: 'definitionId 未配置（工作流编排页列表里的数字 id）' }
    }
    const result = await workflowService.run(definitionId, {}, 0, { source: 'cron' })
    if (result.skipped) {
      return { success: true, message: `工作流 #${definitionId} 上一轮仍在运行，跳过本次触发`, data: result }
    }
    return { success: true, message: `已触发工作流 #${definitionId}，运行 #${result.runId}`, data: result }
  }
}
