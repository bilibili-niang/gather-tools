/**
 * TMDB 片单批量收录定时任务（tmdbIngest）
 *
 * 来源：.docs/09-14/TMDB片单批量收录定时任务需求.md
 * 逻辑主体在 TmdbIngestService（脚本服务端化），本类是薄壳：
 * 重入保护（只认本类型任务行前缀）→ 预算内跑一轮 → cron 日志记录进度与终态。
 *
 * 与 tvFollow（剧集追更）的边界：tvFollow 对库内已有剧集追新集；
 * 本任务从 TMDB 全球热度片单冷启动收录新作品，冷却（keyword lastUsedAt）各自独立。
 */
import { BaseJob } from './base.job'
import type { JobContext, JobResult, ConfigSchema } from '../types'
import { tmdbIngestService } from '@/service/PanCrawl/TmdbIngestService'
import type { TmdbIngestConfig } from '@/service/PanCrawl/TmdbIngestService'
import { logCron } from '@/service/Cron/CronLogger'

const JOB_NAME = 'TMDB 片单批量收录'
const JOB_TYPE = 'tmdbIngest'

export class TmdbIngestJob extends BaseJob {
  name = JOB_NAME
  type = JOB_TYPE
  description = '拉取 TMDB 片单（全球热度 或 按演员收录·仅电影），冷却与库存过滤后逐片搜索网盘资源收录入库'

  async execute(config: TmdbIngestConfig, context: JobContext): Promise<JobResult> {
    // 重入保护：上一轮未跑完则跳过（判定限定本类型任务行，不干扰普通 panCrawl 任务）
    if (await tmdbIngestService.hasRunningRound()) {
      const message = '上一轮 TMDB 收录仍在进行中，本次触发已跳过'
      await logCron({
        jobId: context.jobId,
        jobName: JOB_NAME,
        jobType: JOB_TYPE,
        triggerType: context.triggerType,
        level: 'skip',
        message
      })
      return { success: true, message }
    }

    const onStep = (msg: string, data?: Record<string, any>) =>
      logCron({
        jobId: context.jobId,
        jobName: JOB_NAME,
        jobType: JOB_TYPE,
        triggerType: context.triggerType,
        level: 'step',
        message: msg,
        data
      })

    const result = await tmdbIngestService.runRound(
      {
        catalogType: config?.catalogType === 'movie' ? 'movie' : 'tv',
        personName: String(config?.personName || '').trim() || undefined,
        targetTotal: Number(config?.targetTotal) || 3000,
        batchBudget: Number(config?.batchBudget) || 4,
        batchSize: Number(config?.batchSize) || 50
      },
      onStep
    )

    const summary = `${result.message}：片单 ${result.catalogSize} / 冷却 ${result.cooldownSkipped} / 库存 ${result.inventorySkipped} / 待爬 ${result.pendingCount}，跑 ${result.executedBatches} 批，入库 ${result.imported} / 重复 ${result.duplicate} / 失败 ${result.failed}，耗时 ${result.elapsedMinutes} 分钟`
    await logCron({
      jobId: context.jobId,
      jobName: JOB_NAME,
      jobType: JOB_TYPE,
      triggerType: context.triggerType,
      level: result.ok ? 'success' : 'failed',
      message: summary,
      data: { ...result, failedSamples: result.failedSamples.slice(0, 10) }
    })

    return { success: result.ok, message: summary, data: result }
  }

  /** 列表页「当前进度」列数据源（CronController.listJobs 注入）：读本类型最新任务行 */
  override async getLiveProgress(_jobId?: string): Promise<string | null> {
    try {
      return await tmdbIngestService.getLiveProgress()
    } catch {
      return null
    }
  }

  getConfigSchema(): ConfigSchema {
    return {
      fields: [
        {
          key: 'catalogType',
          label: '片单类型',
          type: 'select',
          default: 'tv',
          required: true,
          options: [
            { value: 'tv', label: '电视剧' },
            { value: 'movie', label: '电影' }
          ]
        },
        {
          key: 'personName',
          label: '按演员收录（选填·仅电影）',
          type: 'string',
          default: '',
          placeholder: '传演员名（如 梁家辉）时片单=该演员参演电影，忽略全球热度片单'
        },
        {
          key: 'targetTotal',
          label: '片单拉取上限',
          type: 'number',
          default: 3000,
          min: 20,
          max: 5000,
          placeholder: '每轮按 预算×批大小×1.5 按需拉取，不超过此上限'
        },
        {
          key: 'batchBudget',
          label: '单轮批次预算',
          type: 'number',
          default: 4,
          min: 1,
          max: 20,
          placeholder: '每批实测 7~25 分钟，4 批约 30~100 分钟'
        },
        { key: 'batchSize', label: '每批片数', type: 'number', default: 50, min: 10, max: 100 }
      ]
    }
  }
}
