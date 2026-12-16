/**
 * Workflow 节点类型注册表（2026-10-19 S2）
 * 唯一扩展点：新增节点 = nodes/ 加一个执行器文件 + NODE_EXECUTORS 一行；
 * 画布物料栏 / node-types 接口 / 引擎分发全部自动跟随。
 */
import type { NodeExecutor } from './types'
import { listProviders } from '@/service/Llm/llmClient'
import { startNode } from './nodes/start'
import { outputNode } from './nodes/output'
import { conditionNode } from './nodes/condition'
import { llmNode } from './nodes/llm'
import { templateNode } from './nodes/template'
import { jsonExtractNode } from './nodes/jsonExtract'
import { arrayOpsNode } from './nodes/arrayOps'
import { httpNode } from './nodes/http'
import { forEachNode } from './nodes/forEach'
import { shareQueryNode } from './nodes/shareQuery'
import { shareUpdateNode } from './nodes/shareUpdate'
import { mailSendNode } from './nodes/mailSend'
import { linkCheckListNode } from './nodes/linkCheckList'
import { linkCheckProbeNode } from './nodes/linkCheckProbe'
import { linkCheckSummaryNode } from './nodes/linkCheckSummary'
import { linkCheckNode } from './nodes/linkCheck'
import { resupplyNode } from './nodes/resupply'
import { notifyNode } from './nodes/notify'
import { resupplyFindNode } from './nodes/resupplyFind'
import { resupplyOneNode } from './nodes/resupplyOne'
import { shareHealthNode } from './nodes/shareHealth'
import { alertCheckNode } from './nodes/alertCheck'
import { tvFollowNode } from './nodes/tvFollow'
import { treeRefreshListNode } from './nodes/treeRefreshList'
import { treeRefreshOneNode } from './nodes/treeRefreshOne'
import { metaEnrichListNode } from './nodes/metaEnrichList'
import { metaEnrichOneNode } from './nodes/metaEnrichOne'
import { panCrawlSearchNode } from './nodes/panCrawlSearch'
import { subflowNode } from './nodes/subflow'
import { panCrawlPersistNode } from './nodes/panCrawlPersist'
import { quarkDirectUrlWarmNode } from './nodes/quarkDirectUrlWarm'
import { itemAutoMatchListNode } from './nodes/itemAutoMatchList'
import { itemAutoMatchOneNode } from './nodes/itemAutoMatchOne'
import { quarkKeepAliveNode } from './nodes/quarkKeepAlive'
import { seoCollectUrlsNode } from './nodes/seoCollectUrls'
import { seoPushEnginesNode } from './nodes/seoPushEngines'
import { dataCleanCronLogsNode } from './nodes/dataCleanCronLogs'
import { dataCleanAppLogNode } from './nodes/dataCleanAppLog'
import { dataCleanReadMessagesNode } from './nodes/dataCleanReadMessages'
import { dataCleanPurgeDeadNoTreeNode } from './nodes/dataCleanPurgeDeadNoTree'
import { dataCleanWorkflowRunsNode } from './nodes/dataCleanWorkflowRuns'
import { dataCleanIllegalRequestsNode } from './nodes/dataCleanIllegalRequests'
import { refreshLandingSnapshotNode } from './nodes/refreshLandingSnapshot'
import { shareInvalidPurgeNode } from './nodes/shareInvalidPurge'
import { shareTotalStatsNode } from './nodes/shareTotalStats'
import { contentDedupScanNode } from './nodes/contentDedupScan'
import { contentDedupRunNode } from './nodes/contentDedupRun'
import { mailReportCollectNode } from './nodes/mailReportCollect'
import { mailReportSendNode } from './nodes/mailReportSend'
import { tmdbIngestRoundNode } from './nodes/tmdbIngestRound'
import { telegramChannelPullNode } from './nodes/telegramChannelPull'
import { treeQueueCountNode } from './nodes/treeQueueCount'
import { treeStartJobNode } from './nodes/treeStartJob'
import { panCrawlZombieGuardNode } from './nodes/panCrawlZombieGuard'
import { panCrawlCreateTaskNode } from './nodes/panCrawlCreateTask'
import { aiReviewBatchNode } from './nodes/aiReviewBatch'
import { marketPullNode } from './nodes/marketPull'
import { newsPullNode } from './nodes/newsPull'
import { marketSaveNode } from './nodes/marketSave'
import { marketBreadthNode } from './nodes/marketBreadth'
import { marketAnomalyMonitorNode } from './nodes/marketAnomalyMonitor'
import { marketWatchedHoldingsNode } from './nodes/marketWatchedHoldings'
import { marketEventAnalysisNode } from './nodes/marketEventAnalysis'
import { marketNewsBatchAnalysisNode } from './nodes/marketNewsBatchAnalysis'
import { marketMailRenderNode } from './nodes/marketMailRender'
import { goldPullNode } from './nodes/goldPull'
import { goldDailyMailNode } from './nodes/goldDailyMail'

const NODE_EXECUTORS: NodeExecutor[] = [
  startNode,
  marketPullNode,
  newsPullNode,
  marketSaveNode,
  marketBreadthNode,
  marketAnomalyMonitorNode,
  marketWatchedHoldingsNode,
  marketEventAnalysisNode,
  marketNewsBatchAnalysisNode,
  marketMailRenderNode,
  goldPullNode,
  goldDailyMailNode,
  conditionNode,
  outputNode,
  // subflow：子工作流调用（实验性，仅调试手动跑过 1 次，无生产 workflow 使用）
  subflowNode,
  llmNode,
  templateNode,
  jsonExtractNode,
  arrayOpsNode,
  httpNode,
  forEachNode,
  shareQueryNode,
  shareUpdateNode,
  mailSendNode,
  linkCheckListNode,
  linkCheckProbeNode,
  linkCheckSummaryNode,
  linkCheckNode,
  resupplyNode,
  // notify：通用通知（极低频，只在 1 个 workflow 里跑过 3 个 step，该 workflow 已废弃）
  notifyNode,
  resupplyFindNode,
  resupplyOneNode,
  shareHealthNode,
  alertCheckNode,
  tvFollowNode,
  treeRefreshListNode,
  treeRefreshOneNode,
  metaEnrichListNode,
  metaEnrichOneNode,
  // panCrawlSearch：网盘搜索（调试辅助，panCrawlCreateTask/ZombieGuard 高频用但 search 仅 5 次）
  panCrawlSearchNode,
  panCrawlPersistNode,
  quarkDirectUrlWarmNode,
  itemAutoMatchListNode,
  itemAutoMatchOneNode,
  quarkKeepAliveNode,
  seoCollectUrlsNode,
  seoPushEnginesNode,
  dataCleanCronLogsNode,
  dataCleanAppLogNode,
  dataCleanReadMessagesNode,
  dataCleanPurgeDeadNoTreeNode,
  dataCleanWorkflowRunsNode,
  dataCleanIllegalRequestsNode,
  refreshLandingSnapshotNode,
  shareInvalidPurgeNode,
  shareTotalStatsNode,
  contentDedupScanNode,
  contentDedupRunNode,
  mailReportCollectNode,
  mailReportSendNode,
  tmdbIngestRoundNode,
  telegramChannelPullNode,
  treeQueueCountNode,
  treeStartJobNode,
  panCrawlZombieGuardNode,
  panCrawlCreateTaskNode,
  aiReviewBatchNode,
]

const executorByType = new Map(NODE_EXECUTORS.map(n => [n.type, n]))

export const getExecutor = (type: string): NodeExecutor | undefined =>
  executorByType.get(type as NodeExecutor['type'])

export const requireExecutor = (type: string): NodeExecutor => {
  const executor = getExecutor(type)
  if (!executor) throw new Error(`未注册的节点类型：${type}（nodeRegistry 缺执行器）`)
  return executor
}

/** node-types 接口 payload：configSchema 动态字段（llm.provider 下拉来自适配器注册表单源） */
export interface NodeTypeDescriptor {
  type: string
  name: string
  icon: string
  group: NodeExecutor['group']
  outputHint: string
  configSchema: NodeExecutor['configSchema']
}

export const getNodeTypes = (): NodeTypeDescriptor[] =>
  NODE_EXECUTORS.map(node => {
    const configSchema = node.configSchema.map(field => {
      if (node.type === 'llm' && field.key === 'provider') {
        return { ...field, options: listProviders().map(p => ({ label: `${p.label}（默认模型 ${p.defaultModel}）`, value: p.id })) }
      }
      return field
    })
    return { type: node.type, name: node.name, icon: node.icon, group: node.group, outputHint: node.outputHint, configSchema }
  })
