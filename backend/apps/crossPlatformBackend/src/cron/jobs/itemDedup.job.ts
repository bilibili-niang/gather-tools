/**
 * 重复作品条目收敛定时任务（2026-12-07）
 *
 * 扫描 t: 条目，若其全部成员资源都已属于某 e: 条目，则合并（边过继+删源行）。
 * 零外部搜索，精确判定，宁可漏并不误并。补 P0 写路径归一之前的存量重复卡。
 */
import { BaseJob } from './base.job'
import type { JobContext, JobResult, ConfigSchema } from '../types'
import { itemDedupService } from '@/service/Share/ItemDedupService'

export interface ItemDedupConfig {
  /** 单次扫描 t: 条目上限 */
  batchSize: number
  /** 只评估不落库（首次上线先用 dryRun 核验判定） */
  dryRun?: boolean
}

export class ItemDedupJob extends BaseJob {
  name = '重复作品条目收敛'
  type = 'itemDedup'
  description = '扫描标题键条目，成员已全部归属某平台条目时合并，消除同名双卡（零外部搜索）'

  async execute(config: ItemDedupConfig, context: JobContext): Promise<JobResult> {
    void context
    const batchSize = Math.min(1000, Math.max(10, Number(config?.batchSize) || 100))
    const dryRun = config?.dryRun === true
    const summary = await itemDedupService.run({ limit: batchSize, dryRun })
    return {
      success: true,
      message: `${dryRun ? 'dryRun 评估' : '收敛'} ${summary.scanned} 条：${dryRun ? '可合并' : '合并'} ${summary.merged}，跳过 ${summary.skipped}，失败 ${summary.failed}`,
      data: summary
    }
  }

  getConfigSchema(): ConfigSchema {
    return {
      fields: [
        { key: 'batchSize', label: '单次扫描条数', type: 'number', default: 100, min: 10, max: 1000, required: true },
        { key: 'dryRun', label: '只评估不落库', type: 'boolean', default: true, required: false }
      ]
    }
  }
}
