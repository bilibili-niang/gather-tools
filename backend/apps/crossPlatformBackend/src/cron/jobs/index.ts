/**
 * 任务注册表
 *
 * 新增任务类型三步：
 * 1. cron/jobs/ 下新建 xxx.job.ts（继承 BaseJob）
 * 2. 在 jobRegistry 注册
 * 3. （内置任务）在 cron/index.ts 的 BUILTIN_JOB_SEEDS 里补 seed 定义
 */
import { BaseJob } from './base.job'
import { PanCrawlJob } from './panCrawl.job'
import { SeoPushJob } from './seoPush.job'
import { DataCleanJob } from './dataClean.job'
import { ShareMaintainJob } from './shareMaintain.job'
import { ShareHealthJob } from './shareHealth.job'
import { AlertCheckJob } from './alertCheck.job'
import { ResupplyJob } from './resupply.job'
import { TvFollowJob } from './tvFollow.job'
import { AiReviewJob } from './aiReview.job'
import { TmdbIngestJob } from './tmdbIngest.job'
import { TreeRefreshJob } from './treeRefresh.job'
import { MailReportJob } from './mailReport.job'
import { ContentDedupJob } from './contentDedup.job'
import { QuarkKeepAliveJob } from './quarkKeepAlive.job'
import { QuarkDirectUrlWarmJob } from './quarkDirectUrlWarm.job'
import { ItemAutoMatchJob } from './itemAutoMatch.job'
import { ItemDedupJob } from './itemDedup.job'
import { MetaEnrichJob } from './metaEnrich.job'
import { TelegramChannelJob } from './telegramChannel.job'
import { WorkflowTriggerJob } from './workflowTrigger.job'
import { MarketOutlookBackfillJob } from './marketOutlookBackfill.job'

/** 具体任务构造器（BaseJob 是抽象类，不能直接用 typeof BaseJob 实例化） */
export type JobConstructor = new () => BaseJob

export const jobRegistry: Record<string, JobConstructor> = {
  panCrawl: PanCrawlJob,
  seoPush: SeoPushJob,
  dataClean: DataCleanJob,
  shareMaintain: ShareMaintainJob,
  shareHealth: ShareHealthJob,
  alertCheck: AlertCheckJob,
  resupply: ResupplyJob,
  tvFollow: TvFollowJob,
  aiReview: AiReviewJob,
  tmdbIngest: TmdbIngestJob,
  treeRefresh: TreeRefreshJob,
  mailReport: MailReportJob,
  contentDedup: ContentDedupJob,
  quarkKeepAlive: QuarkKeepAliveJob,
  quarkDirectUrlWarm: QuarkDirectUrlWarmJob,
  itemAutoMatch: ItemAutoMatchJob,
  itemDedup: ItemDedupJob,
  metaEnrich: MetaEnrichJob,
  telegramChannel: TelegramChannelJob,
  workflowTrigger: WorkflowTriggerJob,
  marketOutlookBackfill: MarketOutlookBackfillJob
}

/** 任务类型列表（GET /api/cron/job-types 返回，含 configSchema 供前端动态表单） */
export function getJobTypes() {
  return Object.entries(jobRegistry).map(([type, JobClass]) => {
    const job = new JobClass()
    return {
      type,
      name: job.name,
      description: job.description,
      configSchema: job.getConfigSchema()
    }
  })
}

export { BaseJob }
