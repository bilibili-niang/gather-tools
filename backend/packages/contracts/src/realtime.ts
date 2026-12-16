/**
 * WS 实时通道契约（前后端单一真源）
 *
 * 迁移自：backend/apps/crossPlatformBackend/src/realtime/eventKey.ts 的 eventKey 前缀字面值
 * （此前在「白名单正则 + 构造函数」双份重复，前端 constants/share.ts 仅镜像 4 前缀、
 * 其余订阅处硬编码字符串，不一致 = 订阅被 isAllowedEventKey 白名单静默拒绝）。
 *
 * 前缀语义与后端 isAllowedEventKey 白名单一一对应；SHARE_META_ENRICH 后端构造函数在用
 * （MetaEnrichService），但其白名单正则历史上有意废弃（不入 isAllowedEventKey），照旧保持。
 * buildEventKey 为纯字符串拼装函数，零依赖。
 */

/** WS topic 前缀（9 种白名单前缀 + meta-enrich 活跃构造前缀） */
export const WS_EVENT = {
  PAN_CRAWL: 'pan-crawl',
  WORKFLOW_RUN: 'workflow:run',
  SHARE_LINK_CHECK: 'share:link-check',
  SHARE_TMDB_ENRICH: 'share:tmdb-enrich',
  SHARE_FILE_TREE_REFRESH: 'share:file-tree-refresh',
  SHARE_EXCEL_IMPORT: 'share:excel-import',
  SHARE_ITEM_ENRICH: 'share:item-enrich',
  SHARE_AI_REVIEW: 'share:ai-review',
  SHARE_META_ENRICH: 'share:meta-enrich',
  USER_MESSAGE: 'user-message',
  MARKET_EVENTS: 'market:events',
  MARKET_GOLD: 'market:gold'
} as const

export type WsEventPrefix = (typeof WS_EVENT)[keyof typeof WS_EVENT]

/** 通用任务型事件 phase（share:* 系） */
export type WsTaskEventPhase = 'progress' | 'finished'

/** pan-crawl 任务专属 phase（多 resource 快照事件） */
export type WsPanCrawlPhase = 'status' | 'progress' | 'resource' | 'finished'

/** 拼装订阅 key：prefix:id:phase；无 phase（workflow:run / user-message）时为 prefix:id */
export const buildEventKey = (prefix: string, id: string, phase?: string): string =>
  phase === undefined ? `${prefix}:${id}` : `${prefix}:${id}:${phase}`

/** WS 报文 type 字段字面值（后端 wsGateway ↔ 前端 realtimeClient 共用，消除 'ping'/'pong' 硬编码漂移） */
export const REALTIME_MESSAGE_TYPE = {
  SUBSCRIBE: 'subscribe',
  UNSUBSCRIBE: 'unsubscribe',
  EVENT: 'event',
  SUBSCRIBED: 'subscribed',
  UNSUBSCRIBED: 'unsubscribed',
  ERROR: 'error',
  PING: 'ping',
  PONG: 'pong'
} as const

// ── 消息结构（迁移自 backend/apps/crossPlatformBackend/src/realtime/protocol.ts）──
// 报文信封结构属前后端强耦合，单一真源放此处；任一端改字段另一端编译期即感知。

/** 客户端 → 服务端 */
export type RealtimeClientMessage =
  | { type: 'subscribe'; requestId?: string; keys: string[] }
  | { type: 'unsubscribe'; requestId?: string; keys: string[] }
  | { type: 'pong' }

/** 服务端推送的事件信封，payload 在 data 里（订阅回调收到的是整个信封，须取 .data） */
export interface RealtimeEvent<T = unknown> {
  type: 'event'
  key: string
  eventId: string
  sequence: number
  timestamp: number
  data: T
}

/** 订阅/退订回执 */
export interface RealtimeAck {
  type: 'subscribed' | 'unsubscribed'
  requestId?: string
  keys: string[]
}

/** 错误响应 */
export interface RealtimeError {
  type: 'error'
  requestId?: string
  code: string
  message: string
}

/** 服务端 → 客户端 */
export type RealtimeServerMessage = RealtimeEvent | RealtimeAck | RealtimeError | { type: 'ping'; timestamp: number }

/** 事件总线入参 */
export interface RealtimePublishEvent<T = unknown> {
  key: string
  data: T
}
