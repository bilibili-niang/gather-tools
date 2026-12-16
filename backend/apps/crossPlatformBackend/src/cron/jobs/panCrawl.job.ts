/**
 * 网盘资源爬取定时任务
 *
 * 来源：.docs/08-26/定时任务系统需求实现文档.md §6.2.2（审查修订版）
 *
 * 流程：
 * 1. 检查是否有运行中的爬取任务（有则跳过本次；超 3 分钟无进度更新的僵尸任务先标失败再继续）
 * 2. 创建 auto 模式爬取任务（PanCrawlService.createTask 内部自动异步 runTask）
 * 3. 轮询等待任务完成（5s 间隔，默认 30 分钟超时）
 * 4. 爬取到的链接直接写入 share 表（不再需要 batchImport）
 */
import { BaseJob } from './base.job'
import type { JobContext, JobResult, ConfigSchema } from '../types'
import { panCrawlService } from '@/service/PanCrawl/PanCrawlService'
import { PAN_CRAWL_MAX_PAGE_LIMIT } from '@/service/PanCrawl/constants'
import { detailOnlyLogger } from '@/config/log4j'
import { logCron } from '@/service/Cron/CronLogger'
import type { KeywordSource, DoubanTag } from '@/service/PanCrawl/search/movieKeywordCollector'

export interface PanCrawlConfig {
  /** 每个关键词的搜索页数 */
  pageLimit: number
  /** 搜索后缀（追加到每个关键词之后） */
  searchSuffix?: string
  /** 2026-08-28 step1：自动模式关键词来源（默认 ["douban","maoyan"]） */
  keywordSources?: KeywordSource[]
  /** 2026-08-28 step1：豆瓣标签轮换池（默认 ["热门"]） */
  doubanTags?: DoubanTag[]
  // 2026-09-09 传参简化：keywordLimit/autoImport/cooldownDays 已从配置摘除——
  // keywordLimit 写死 PAN_CRAWL_KEYWORD_LIMIT=20、cooldownDays 写死 PAN_CRAWL_COOLDOWN_DAYS=10、爬取数据始终入库；
  // 历史 cron_config JSON 里的这三个键会被解构自然忽略，无需清洗
  // 2026-09-29 分类体系退役：categoryId 配置同步摘除（历史 config JSON 残键解构自然忽略）
}

const POLL_INTERVAL_MS = 5 * 1000
const DEFAULT_TIMEOUT_MS = 30 * 60 * 1000
/** 运行中任务超过该时长无进度更新（updatedAt 未变）视为僵尸，标失败后继续执行
 *  设 10 分钟：千帆 AI 搜索单 query 实测 30~60s，20 关键词连续跑需 15~20 分钟，
 *  3 分钟阈值过严，正常长任务会被误判僵尸（兜底文案动态取阈值，历史上写死「3 分钟」与实际不符） */
const ZOMBIE_STALE_MS = 10 * 60 * 1000

export class PanCrawlJob extends BaseJob {
  name = '网盘资源爬取'
  type = 'panCrawl'
  description = '从豆瓣等网站获取热门影视关键词，自动搜索并提取网盘资源链接'

  async execute(config: PanCrawlConfig, context: JobContext): Promise<JobResult> {
    const {
      pageLimit = 1,
      searchSuffix,
      keywordSources,
      doubanTags
    } = config || {}

    detailOnlyLogger.trace(`[PanCrawlJob] 开始执行 job=${context.jobId} trigger=${context.triggerType} 配置: pageLimit=${pageLimit} keywordSources=${JSON.stringify(keywordSources)} doubanTags=${JSON.stringify(doubanTags)}`)

    // 1. 僵尸守卫（实现下沉 PanCrawlService.guardZombie，工作流节点共用）：
    //    有 running 任务——超时僵尸标失败放行；活任务在跑则跳过本次
    const guard = await panCrawlService.guardZombie(ZOMBIE_STALE_MS)
    if (!guard.canRun) {
      const message = '已有爬取任务在运行，跳过本次执行'
      detailOnlyLogger.trace(`[PanCrawlJob] ${message}`)
      await logCron({
        jobId: context.jobId,
        jobName: '网盘资源爬取',
        jobType: 'panCrawl',
        triggerType: context.triggerType,
        level: 'skip',
        message
      })
      return { success: true, message }
    }

    // 2. 创建自动爬取任务（内部自动异步启动）
    await logCron({
      jobId: context.jobId,
      jobName: '网盘资源爬取',
      jobType: 'panCrawl',
      triggerType: context.triggerType,
      level: 'step',
      message: `配置: pageLimit=${pageLimit}`
    })

    const task = await panCrawlService.createTask('system', {
      mode: 'auto',
      pageLimit,
      searchSuffix,
      keywordSources,
      doubanTags,
      remark: `定时任务触发（${context.triggerType}）`
    })
    const taskId = (task as any).id
    detailOnlyLogger.trace(`[PanCrawlJob] 爬取任务已创建: ${taskId}`)

    await logCron({
      jobId: context.jobId,
      jobName: '网盘资源爬取',
      jobType: 'panCrawl',
      triggerType: context.triggerType,
      level: 'step',
      message: `爬取任务已创建: ${taskId}`
    })

    // 3. 等待任务完成
    const result = await this.waitForTaskComplete(taskId, DEFAULT_TIMEOUT_MS)
    detailOnlyLogger.trace(`[PanCrawlJob] 爬取任务完成: extracted=${result.extractedCount}, imported=${result.importedCount}, duplicate=${result.duplicateCount}`)

    await logCron({
      jobId: context.jobId,
      jobName: '网盘资源爬取',
      jobType: 'panCrawl',
      triggerType: context.triggerType,
      level: 'step',
      message: `爬取完成，提取 ${result.extractedCount} 条 / 新增 ${result.importedCount} 条 / 去重 ${result.duplicateCount} 条`,
      data: {
        panLinkCount: result.panLinkCount,
        extractedCount: result.extractedCount,
        importedCount: result.importedCount,
        duplicateCount: result.duplicateCount
      }
    })

    return {
      success: true,
      message: `爬取完成，提取 ${result.extractedCount} 条 / 新增 ${result.importedCount} 条 / 去重 ${result.duplicateCount} 条`,
      data: {
        taskId,
        panLinkCount: result.panLinkCount,
        extractedCount: result.extractedCount,
        importedCount: result.importedCount,
        duplicateCount: result.duplicateCount
      }
    }
  }

  /** 轮询等待爬取任务进入终态 */
  private async waitForTaskComplete(taskId: string, timeoutMs: number): Promise<{ status: string; panLinkCount: number; extractedCount: number; importedCount: number; duplicateCount: number; errorMessage: string | null }> {
    const startTime = Date.now()

    while (Date.now() - startTime < timeoutMs) {
      const task: any = await panCrawlService.getTask(taskId)

      if (['success', 'failed', 'canceled'].includes(task.status)) {
        if (task.status !== 'success') {
          throw new Error(`爬取任务${task.status === 'failed' ? '失败' : '已取消'}: ${task.errorMessage || '无详细信息'}`)
        }
        return {
          status: task.status,
          panLinkCount: task.panLinkCount || 0,
          extractedCount: task.extractedCount ?? task.panLinkCount ?? 0,
          importedCount: task.importedCount ?? 0,
          duplicateCount: task.duplicateCount ?? 0,
          errorMessage: task.errorMessage
        }
      }

      await new Promise(resolve => setTimeout(resolve, POLL_INTERVAL_MS))
    }

    throw new Error('爬取任务超时（30 分钟）')
  }

  /** 列表页「当前进度」列数据源：读运行中的爬取任务行实时统计（排除 tmdbIngest 的收录批次行） */
  override async getLiveProgress(_jobId?: string): Promise<string | null> {
    try {
      const { default: PanCrawlTaskRepository } = await import('@/repository/PanCrawlTaskRepository')
      const t = await new PanCrawlTaskRepository().findRunningProgress()
      if (!t) return null
      return `已爬 ${t.processedKeywords ?? 0}/${t.totalKeywords ?? '?'} 关键词 · 入库 ${t.importedCount ?? 0}`
    } catch {
      return null
    }
  }

  getConfigSchema(): ConfigSchema {
    return {
      fields: [
        { key: 'pageLimit', label: '搜索页数', type: 'number', default: 1, min: 1, max: PAN_CRAWL_MAX_PAGE_LIMIT, required: true },
        {
          key: 'keywordSources',
          label: '关键词来源',
          type: 'select',
          multiple: true,
          default: ['douban', 'maoyan'],
          options: [
            { value: 'douban', label: '豆瓣' },
            { value: 'maoyan', label: '猫眼' }
          ],
          placeholder: '留空则使用全部来源'
        },
        {
          key: 'doubanTags',
          label: '豆瓣标签轮换池',
          type: 'select',
          multiple: true,
          default: ['热门'],
          options: [
            { value: '热门', label: '热门（电影）' },
            { value: '高分', label: '高分（电影）' },
            { value: '电视剧', label: '电视剧' },
            { value: '综艺', label: '综艺' }
          ],
          placeholder: '每轮只取一个标签请求豆瓣，多标签顺序轮换'
        },
        { key: 'searchSuffix', label: '搜索后缀', type: 'string', placeholder: '如：4K 夸克网盘 百度网盘 阿里云盘' }
        // 2026-09-09 传参简化：keywordLimit（写死 20）/ autoImport（始终入库）/ cooldownDays（写死 10 天）已从配置表单摘除
        // 2026-09-29 分类体系退役：categoryId 配置项同步摘除
      ]
    }
  }
}
