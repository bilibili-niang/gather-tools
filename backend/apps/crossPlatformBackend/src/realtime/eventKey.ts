/**
 * WS 实时事件 key 的白名单正则与构造函数
 *
 * 2026-11-04 契约治理（C02）：topic 前缀字面值迁入 @zandian/contracts 的 WS_EVENT
 * （此前前缀在「正则 + 构造函数」双份字面重复，前端订阅常量缺失六类前缀，
 * 不一致 = 订阅被 isAllowedEventKey 静默拒绝）。正则与构造函数均从共享常量派生，
 * isAllowedEventKey / parseEventKey 行为与迁移前完全一致。
 */
import { WS_EVENT, buildEventKey } from '@zandian/contracts'
import type { WsPanCrawlPhase, WsTaskEventPhase } from '@zandian/contracts'

const PAN_CRAWL_KEY = new RegExp(`^${WS_EVENT.PAN_CRAWL}:task:([a-zA-Z0-9_-]+):(status|progress|resource|finished)$`)
// 工作流运行事件（2026-10-19 LLM 编排平台）：runId 为数值自增
const WORKFLOW_RUN_KEY = new RegExp(`^${WS_EVENT.WORKFLOW_RUN}:([0-9]+)$`)
const SHARE_LINK_CHECK_KEY = new RegExp(`^${WS_EVENT.SHARE_LINK_CHECK}:([a-zA-Z0-9_-]+):(progress|finished)$`)
const SHARE_TMDB_ENRICH_KEY = new RegExp(`^${WS_EVENT.SHARE_TMDB_ENRICH}:([a-zA-Z0-9_-]+):(progress|finished)$`)
const SHARE_FILE_TREE_REFRESH_KEY = new RegExp(`^${WS_EVENT.SHARE_FILE_TREE_REFRESH}:([a-zA-Z0-9_-]+):(progress|finished)$`)
const SHARE_EXCEL_IMPORT_KEY = new RegExp(`^${WS_EVENT.SHARE_EXCEL_IMPORT}:([a-zA-Z0-9_-]+):(progress|finished)$`)
const SHARE_ITEM_ENRICH_KEY = new RegExp(`^${WS_EVENT.SHARE_ITEM_ENRICH}:([a-zA-Z0-9_-]+):(progress|finished)$`)
const SHARE_AI_REVIEW_KEY = new RegExp(`^${WS_EVENT.SHARE_AI_REVIEW}:([a-zA-Z0-9_-]+):(progress|finished)$`)
// 前缀有意废弃于白名单（迁移前 _SHARE_META_ENRICH_KEY 同形态）：构造函数在用（MetaEnrichService），但不入 isAllowedEventKey
const _SHARE_META_ENRICH_KEY = new RegExp(`^${WS_EVENT.SHARE_META_ENRICH}:([a-zA-Z0-9_-]+):(progress|finished)$`)
const USER_MESSAGE_KEY = new RegExp(`^${WS_EVENT.USER_MESSAGE}:([a-zA-Z0-9_-]+)$`)
// 市场情报域（T1-8）：事件时间轴按交易日、黄金行情/告警全局频道
const MARKET_EVENTS_KEY = new RegExp(`^${WS_EVENT.MARKET_EVENTS}:([0-9]{4}-[0-9]{2}-[0-9]{2})$`)
const MARKET_GOLD_KEY = new RegExp(`^${WS_EVENT.MARKET_GOLD}$`)

export const createPanCrawlEventKey = (taskId: string, event: WsPanCrawlPhase) =>
  buildEventKey(`${WS_EVENT.PAN_CRAWL}:task`, taskId, event)

export const createShareLinkCheckEventKey = (jobId: string, event: WsTaskEventPhase) =>
  buildEventKey(WS_EVENT.SHARE_LINK_CHECK, jobId, event)

export const createShareTmdbEnrichEventKey = (jobId: string, event: WsTaskEventPhase) =>
  buildEventKey(WS_EVENT.SHARE_TMDB_ENRICH, jobId, event)

export const createShareFileTreeRefreshEventKey = (jobId: string, event: WsTaskEventPhase) =>
  buildEventKey(WS_EVENT.SHARE_FILE_TREE_REFRESH, jobId, event)

export const createShareExcelImportEventKey = (jobId: string, event: WsTaskEventPhase) =>
  buildEventKey(WS_EVENT.SHARE_EXCEL_IMPORT, jobId, event)

export const createShareItemEnrichEventKey = (jobId: string, event: WsTaskEventPhase) =>
  buildEventKey(WS_EVENT.SHARE_ITEM_ENRICH, jobId, event)

export const createShareAiReviewEventKey = (runId: string, event: WsTaskEventPhase) =>
  buildEventKey(WS_EVENT.SHARE_AI_REVIEW, runId, event)

export const createShareMetaEnrichEventKey = (jobId: string, event: WsTaskEventPhase) =>
  buildEventKey(WS_EVENT.SHARE_META_ENRICH, jobId, event)

export const createUserMessageEventKey = (userId: string) => buildEventKey(WS_EVENT.USER_MESSAGE, userId)

export const createMarketEventsEventKey = (tradeDate: string) => buildEventKey(WS_EVENT.MARKET_EVENTS, tradeDate)

export const createMarketGoldEventKey = () => WS_EVENT.MARKET_GOLD

export const isAllowedEventKey = (key: string) =>
  PAN_CRAWL_KEY.test(key) || WORKFLOW_RUN_KEY.test(key) || SHARE_LINK_CHECK_KEY.test(key) || SHARE_TMDB_ENRICH_KEY.test(key) || SHARE_FILE_TREE_REFRESH_KEY.test(key) || SHARE_EXCEL_IMPORT_KEY.test(key) || SHARE_ITEM_ENRICH_KEY.test(key) || SHARE_AI_REVIEW_KEY.test(key) || USER_MESSAGE_KEY.test(key) || MARKET_EVENTS_KEY.test(key) || MARKET_GOLD_KEY.test(key)

export const parseEventKey = (key: string) => {
  const panCrawlMatch = PAN_CRAWL_KEY.exec(key)
  if (panCrawlMatch) {
    return {
      namespace: 'pan-crawl',
      taskId: panCrawlMatch[1],
      event: panCrawlMatch[2] as WsPanCrawlPhase
    }
  }
  const linkCheckMatch = SHARE_LINK_CHECK_KEY.exec(key)
  if (linkCheckMatch) {
    return { namespace: 'share-link-check', jobId: linkCheckMatch[1], event: linkCheckMatch[2] as WsTaskEventPhase }
  }
  const tmdbEnrichMatch = SHARE_TMDB_ENRICH_KEY.exec(key)
  if (tmdbEnrichMatch) {
    return { namespace: 'share-tmdb-enrich', jobId: tmdbEnrichMatch[1], event: tmdbEnrichMatch[2] as WsTaskEventPhase }
  }
  const fileTreeRefreshMatch = SHARE_FILE_TREE_REFRESH_KEY.exec(key)
  if (fileTreeRefreshMatch) {
    return { namespace: 'share-file-tree-refresh', jobId: fileTreeRefreshMatch[1], event: fileTreeRefreshMatch[2] as WsTaskEventPhase }
  }
  const excelImportMatch = SHARE_EXCEL_IMPORT_KEY.exec(key)
  if (excelImportMatch) {
    return { namespace: 'share-excel-import', jobId: excelImportMatch[1], event: excelImportMatch[2] as WsTaskEventPhase }
  }
  const itemEnrichMatch = SHARE_ITEM_ENRICH_KEY.exec(key)
  if (itemEnrichMatch) {
    return { namespace: 'share-item-enrich', jobId: itemEnrichMatch[1], event: itemEnrichMatch[2] as WsTaskEventPhase }
  }
  const aiReviewMatch = SHARE_AI_REVIEW_KEY.exec(key)
  if (aiReviewMatch) {
    return { namespace: 'share-ai-review', runId: aiReviewMatch[1], event: aiReviewMatch[2] as WsTaskEventPhase }
  }
  return null
}
