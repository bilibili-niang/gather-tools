/**
 * Workflow 域枚举常量（2026-10-19 LLM 编排工作流平台）
 *
 * 2026-11-04 契约治理（C02）：RUN_STATUS / STEP_STATUS 运行态真源迁入 @zandian/contracts
 * （shared/contracts，与前端 constants/workflow.ts 共享单一真源），本文件 re-export 维持
 * 既有导入路径零改动；VALUES 数组改为从共享枚举派生（消灭字面重复，原无消费方依赖元组类型）；
 * 节点类型 NODE_TYPES（与 service/Workflow/nodeRegistry 执行器注册一一对应）与
 * 邮件模板来源 MAIL_TEMPLATE_SOURCE 为后端专属，留在此处。
 */
import { RUN_STATUS, STEP_STATUS } from '@zandian/contracts'
import type { RunStatus, StepStatus } from '@zandian/contracts'

export { RUN_STATUS, STEP_STATUS } from '@zandian/contracts'
export type { RunStatus, StepStatus } from '@zandian/contracts'

export const RUN_STATUS_VALUES: RunStatus[] = Object.values(RUN_STATUS)

export const STEP_STATUS_VALUES: StepStatus[] = Object.values(STEP_STATUS)

/**
 * 节点类型（67 个，与 service/Workflow/nodeRegistry 的执行器注册、nodes/ 实现 type 字段
 * 三方一一对应；2026-11-19 P4 修正：原数组 69 元素含 linkCheckList/linkCheckProbe/
 * linkCheckSummary 三项重复登记，注释亦失真写「16 个」——重复项已删，勿再追加重复值；
 * 2026-12-04 日志表治理 +dataCleanWorkflowRuns/+dataCleanIllegalRequests）
 */
export const NODE_TYPES = [
  'start',
  'condition',
  'output',
  'llm',
  'template',
  'jsonExtract',
  'arrayOps',
  'http',
  'forEach',
  'shareQuery',
  'shareUpdate',
  'mailSend',
  'linkCheckList',
  'linkCheckProbe',
  'linkCheckSummary',
  'linkCheck',
  'resupply',
  'notify',
  'resupplyFind',
  'resupplyOne',
  'shareHealth',
  'alertCheck',
  'tvFollow',
  'treeRefreshList',
  'treeRefreshOne',
  'metaEnrichList',
  'metaEnrichOne',
  'subflow',
  'panCrawlSearch',
  'panCrawlPersist',
  'quarkDirectUrlWarm',
  'itemAutoMatchList',
  'itemAutoMatchOne',
  'quarkKeepAlive',
  'seoCollectUrls',
  'seoPushEngines',
  'dataCleanCronLogs',
  'dataCleanAppLog',
  'dataCleanReadMessages',
  'dataCleanPurgeDeadNoTree',
  'dataCleanWorkflowRuns',
  'dataCleanIllegalRequests',
  'refreshLandingSnapshot',
  'shareInvalidPurge',
  'shareTotalStats',
  'contentDedupScan',
  'contentDedupRun',
  'mailReportCollect',
  'mailReportSend',
  'tmdbIngestRound',
  'telegramChannelPull',
  'treeQueueCount',
  'treeStartJob',
  'panCrawlZombieGuard',
  'panCrawlCreateTask',
  'aiReviewBatch',
  'marketPull',
  'newsPull',
  'marketSave',
  'marketBreadth',
  'marketAnomalyMonitor',
  'marketWatchedHoldings',
  'marketEventAnalysis',
  'marketNewsBatchAnalysis',
  'marketMailRender',
  'goldPull',
  'goldDailyMail'
] as const
export type NodeType = (typeof NODE_TYPES)[number]

/** 邮件模板来源 */
export const MAIL_TEMPLATE_SOURCE = { AI: 'ai', MANUAL: 'manual' } as const
export type MailTemplateSource = (typeof MAIL_TEMPLATE_SOURCE)[keyof typeof MAIL_TEMPLATE_SOURCE]
