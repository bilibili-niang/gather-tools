/**
 * Share 维护定时任务
 *
 * 迁移自旧 service/Cron/schedulerService.ts 的内置任务（审查修正 #1）：
 *   1. 资源总数巡检（原每小时；曾名「分类统计巡检」，2026-09-29 分类体系退役后正名）
 *   2. 失效链接自动软删（2026-10-10：linkStatus=2 持续 N 天 → 回收站，防死链存量再生）
 * 2026-11-26：「长期无访问自动下架」整体移除——链接活着只是没人看，不构成下架理由
 *
 * 合并为单 job 串行执行，默认 30 分钟间隔；各项均幂等，可通过 config 关闭单项。
 * 2026-10-22 解耦：三项实现下沉 ShareMaintainService（工作流节点共用），本文件只剩 job 壳。
 */
import { BaseJob } from './base.job'
import type { JobContext, JobResult, ConfigSchema } from '../types'
import { detailOnlyLogger, info as logInfo } from '@/config/log4j'
import { invalidPurge, totalStats } from '@/service/Share/ShareMaintainService'

export interface ShareMaintainConfig {
  /** 启用资源总数巡检（历史键名 enableCategoryStats 已废弃，解构自然忽略） */
  enableTotalStats: boolean
  /** 启用失效链接自动软删（2026-10-10 防再生：复探判定 linkStatus=2 持续 N 天后入回收站，可恢复） */
  enableInvalidPurge: boolean
  /** 失效持续天数阈值（给分享复活留窗口；部署时存量失效均 <7 天，14 天阈值天然无立即误删面） */
  invalidPurgeDays: number
}

export class ShareMaintainJob extends BaseJob {
  name = 'Share 维护任务'
  type = 'shareMaintain'
  description = '资源总数巡检 / 失效链接自动软删（原内置调度任务合并）'

  async execute(config: ShareMaintainConfig, context: JobContext): Promise<JobResult> {
    void context
    const { enableTotalStats = true, enableInvalidPurge = true } = config || {}
    const invalidPurgeDays = Math.min(180, Math.max(3, Math.floor(Number(config?.invalidPurgeDays) || 14)))
    const messages: string[] = []

    if (enableInvalidPurge) {
      // 失效自动软删（回收站可恢复；linkCheckedAt 早于阈值才删——单次误标有 N 天复活窗口）
      const count = await invalidPurge(invalidPurgeDays)
      if (count > 0) {
        messages.push(`失效链接自动软删 ${count} 条（失效超 ${invalidPurgeDays} 天）`)
        logInfo(`[ShareMaintainJob] 失效自动软删 ${count} 条（阈值 ${invalidPurgeDays} 天）`)
      }
    }

    if (enableTotalStats) {
      const total = await totalStats()
      messages.push(`当前 share 总数 ${total}`)
      detailOnlyLogger.trace(`[ShareMaintainJob] 当前 share 总数 ${total}`)
    }

    return {
      success: true,
      message: messages.length ? messages.join('，') : '执行完成，无需处理项',
      data: { messages }
    }
  }

  getConfigSchema(): ConfigSchema {
    return {
      fields: [
        { key: 'enableInvalidPurge', label: '失效链接自动软删（回收站）', type: 'boolean', default: true },
        { key: 'invalidPurgeDays', label: '失效持续天数阈值', type: 'number', default: 14, min: 3, max: 180, required: false },
        { key: 'enableTotalStats', label: '资源总数巡检', type: 'boolean', default: true }
      ]
    }
  }
}
