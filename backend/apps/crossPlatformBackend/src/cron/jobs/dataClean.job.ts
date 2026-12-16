/**
 * 数据清理定时任务
 *
 * - 清理 cron_log 过期日志（保留天数可配）。来源：.docs/08-26/定时任务系统需求实现文档.md §10.2
 * - 清理 app_log 应用日志（表大小超阈值时分批删除最旧数据至目标大小）
 * - 清理过期已读用户消息（0925 消息盒子，保留天数可配；未读不清理）
 * - 硬删「确定性失效(linkStatus=2)且无树」的资源（2026-10-13 用户拍板：确定无树即可硬删；
 *   只删 2=失效（探测器确定性判死：分享已取消/内容失效），不动 3=ERROR（网络抖动不确定））
 *
 * 2026-10-22 解耦：四项清理实现下沉 DataCleanService（工作流 dataClean* 节点共用），本文件只剩 job 壳。
 */
import { BaseJob } from './base.job'
import type { JobContext, JobResult, ConfigSchema } from '../types'
import { detailOnlyLogger } from '@/config/log4j'
import {
  cleanCronLogs,
  cleanAppLog,
  cleanReadMessages,
  purgeDeadNoTree,
  refreshLandingSnapshot,
  refreshSitemapSnapshot
} from '@/service/DataCleanService'

export interface DataCleanConfig {
  /** 日志保留天数 */
  logRetentionDays: number
  /** app_log 表大小上限（MB），超过触发清理 */
  appLogMaxSizeMB: number
  /** app_log 清理目标大小（MB） */
  appLogTargetSizeMB: number
  /** 已读用户消息保留天数（0925 消息盒子；未读不受影响） */
  messageReadRetentionDays: number
  /** 硬删「确定性失效(linkStatus=2)且无树」的资源（2026-10-13 用户拍板：确定无树即可硬删）
   *  只删 2=失效（探测器确定性判死：分享已取消/内容失效），不动 3=ERROR（网络抖动不确定） */
  hardDeleteDeadNoTree: boolean
}

export class DataCleanJob extends BaseJob {
  name = '数据清理'
  type = 'dataClean'
  description =
    '清理过期 cron_log/app_log/已读消息 + 硬删「确定性失效且无树」资源（linkStatus=2 确定性判死）'

  async execute(config: DataCleanConfig, context: JobContext): Promise<JobResult> {
    void context
    const retentionDays = Math.max(1, Number(config?.logRetentionDays) || 90)
    // P1 口径统一（2026-12-04）：100/50 → 40/15，与 cron 遗留配置及工作流节点默认值对齐
    const maxSizeMB = Math.max(10, Number(config?.appLogMaxSizeMB) || 40)
    const targetSizeMB = Math.max(1, Number(config?.appLogTargetSizeMB) || 15)
    const messageDays = Math.max(1, Number(config?.messageReadRetentionDays) || 30)

    const deleted = await cleanCronLogs(retentionDays)
    detailOnlyLogger.trace(`[DataCleanJob] 清理 ${deleted} 条 ${retentionDays} 天前的执行日志`)

    const { deleted: appLogDeleted, beforeMB: currentSizeMB, afterMB: appLogFinalSizeMB } = await cleanAppLog(maxSizeMB, targetSizeMB)
    if (appLogDeleted > 0) {
      detailOnlyLogger.trace(
        `[DataCleanJob] app_log 当前 ${currentSizeMB.toFixed(1)}MB 超过 ${maxSizeMB}MB，已删除 ${appLogDeleted} 条最旧日志（目标 ${targetSizeMB}MB），压缩后 ${appLogFinalSizeMB.toFixed(1)}MB`
      )
    }

    const messageDeleted = await cleanReadMessages(messageDays)
    if (messageDeleted > 0) {
      detailOnlyLogger.trace(`[DataCleanJob] 清理 ${messageDeleted} 条 ${messageDays} 天前的已读用户消息`)
    }

    let deadPurged = 0
    if (config?.hardDeleteDeadNoTree !== false) {
      deadPurged = await purgeDeadNoTree()
      if (deadPurged > 0) {
        detailOnlyLogger.trace(`[DataCleanJob] 硬删 ${deadPurged} 条确定性失效且无树的资源（linkStatus=2）`)
      }
    }

    // 刷新落地页聚合快照（landingSummary 接口直接读 cron_config，避免每次请求触发慢查询）
    await refreshLandingSnapshot()
    detailOnlyLogger.trace('[DataCleanJob] landingSummary 快照已刷新')

    // 刷新 sitemap XML 快照（getSitemapXml 接口直接读 cron_config，避免每次请求触发慢查询）
    await refreshSitemapSnapshot()
    detailOnlyLogger.trace('[DataCleanJob] sitemap 快照已刷新')

    return {
      success: true,
      message: `清理完成，删除 ${deleted} 条过期执行日志（保留 ${retentionDays} 天）` +
        (currentSizeMB > maxSizeMB
          ? `；app_log ${currentSizeMB.toFixed(1)}MB 超限，删除 ${appLogDeleted} 条最旧日志，压缩后 ${appLogFinalSizeMB.toFixed(1)}MB`
          : `；app_log ${currentSizeMB.toFixed(1)}MB 未超限`) +
        `；已读消息删除 ${messageDeleted} 条（保留 ${messageDays} 天）` +
        `；失效无树硬删 ${deadPurged} 条`,
      data: {
        deleted,
        deadPurged,
        retentionDays,
        appLogDeleted,
        appLogSizeMB: Number(currentSizeMB.toFixed(1)),
        appLogFinalSizeMB: Number(appLogFinalSizeMB.toFixed(1)),
        messageDeleted,
        messageReadRetentionDays: messageDays
      }
    }
  }

  getConfigSchema(): ConfigSchema {
    return {
      fields: [
        { key: 'logRetentionDays', label: '日志保留天数', type: 'number', default: 90, min: 1, max: 365, required: true },
        { key: 'appLogMaxSizeMB', label: '应用日志表大小上限(MB)', type: 'number', default: 40, min: 10, max: 10000, required: false },
        { key: 'appLogTargetSizeMB', label: '应用日志清理目标大小(MB)', type: 'number', default: 15, min: 1, max: 5000, required: false },
        { key: 'messageReadRetentionDays', label: '已读消息保留天数', type: 'number', default: 30, min: 1, max: 365, required: false },
        { key: 'hardDeleteDeadNoTree', label: '硬删「确定性失效且无树」资源', type: 'boolean', default: true }
      ]
    }
  }
}
