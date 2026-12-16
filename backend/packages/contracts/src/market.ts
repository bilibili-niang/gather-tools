/**
 * Market 业务域契约（前后端单一真源）
 *
 * 迁移自（2026-11-19 P1 批次，方案：.docs/11-19/admin前后端架构深度分析与解耦抽离总案.md §2.6）：
 *   - 后端 service/Market/MarketService.ts 的 DIRECTION_BENCHMARKS/OUTLOOK_ACTIONS/CONVICTIONS
 *   - 后端 controller/Market/MarketController.ts 的 SOURCE_META sourceKey→name
 *   - 前端 constants/market.ts 的 MARKET_DIRECTIONS/DIRECTION_META 键集
 *   - 前端 api/market/index.ts 的 MarketQuoteRow/MarketNewsRow/订阅 DTO 手写 interface
 *
 * 纪律：本包只放纯数据（as const 字面值 + typeof 派生类型 + 纯 interface），
 * 展示用 LABELS/META（减仓/减持、强/把握较大、红涨绿跌色板）留各端派生。
 */

// ============ 方向（DIRECTION） ============

/**
 * 行情方向键集（前后端单一真源）。
 * pan_market（全市场 ETF 采集方向，2026-11-10 扩收录）：只采行情无基准锚、无研判——
 * benchmark 为空串是**显式设计**而非缺失（前端 DIRECTION_META 注释口径一致）。
 */
export const MARKET_DIRECTIONS = ['tech', 'bond_dividend_lowvol', 'pan_market'] as const

export type MarketDirection = (typeof MARKET_DIRECTIONS)[number]

/** 方向 → 基准 secid（pan_market 显式空串 = 无基准锚） */
export const DIRECTION_BENCHMARKS: Record<MarketDirection, string> = {
  tech: '1.000688',
  bond_dividend_lowvol: '2.H30269',
  pan_market: ''
}

// ============ 研判动作（ACTION）/ 信心（CONVICTION） ============

export const OUTLOOK_ACTIONS = ['buy', 'reduce', 'hold'] as const

export type OutlookAction = (typeof OUTLOOK_ACTIONS)[number]

export const CONVICTIONS = ['high', 'medium', 'low'] as const

export type Conviction = (typeof CONVICTIONS)[number]

/** 盘前/盘后时段 */
export const MARKET_SLOTS = ['am', 'pm'] as const

export type MarketSlot = (typeof MARKET_SLOTS)[number]

// ============ 行情源（SOURCE，8 源） ============

/**
 * 已接入源 key 集（与后端 MarketController SOURCE_META / parser 注册面演进同步）。
 * 展示名/kind/capabilities/tradeDateBasis 等富元数据属后端专属（parser 实现细节），留后端。
 */
export const MARKET_SOURCE_KEYS = [
  'eastmoney',
  'tencent',
  'sina',
  'fund',
  'cls',
  'wallstreetcn',
  'jin10',
  'sina7x24'
] as const

export type MarketSourceKey = (typeof MARKET_SOURCE_KEYS)[number]

// ============ 行/实体结构（双端镜像字段集） ============

/** 行情日快照行（GET /api/market/quote/daily 列表项；时间字段序列化后为 string） */
export interface MarketQuoteRow {
  id: number
  tradeDate: string
  direction: string
  symbol: string
  symbolName: string | null
  source: string
  open: number | null
  high: number | null
  low: number | null
  close: number | null
  prevClose: number | null
  /** 涨跌幅 % */
  changePct: number | null
  /** 股 */
  volume: number | null
  /** 元 */
  turnover: number | null
  extra: Record<string, unknown> | null
  createdAt: string
}

/** 新闻行（GET /api/market/news 列表项） */
export interface MarketNewsRow {
  id: number
  direction: string
  source: string
  title: string
  summary: string | null
  url: string | null
  publishedAt: string | null
  multiSourceConfirmed: boolean
  extra: Record<string, unknown> | null
  createdAt: string
}

/** 研判行（GET /api/market/outlook 列表项） */
export interface MarketOutlookRow {
  id: number
  tradeDate: string
  direction: string
  slot: MarketSlot
  benchmarkSymbol: string
  runId: number | null
  action: OutlookAction
  amountSuggestion: number | null
  conviction: Conviction
  watchedFocus: Array<{ symbol: string; conclusion?: string }> | null
  reasons: string | null
  newsRefs: Record<string, unknown> | null
  riskNotes: string | null
  actualChangePct: number | null
  hit: boolean | null
}

// ============ 订阅 DTO（PUT /api/market/subscription 请求体） ============

/** 标的池元素 */
export interface MarketSymbol {
  /** 标的代码（secid/基金代码/rate 键，如 588000 / 171.CN10Y） */
  code: string
  name?: string
  /** etf | fund | stock | rate（§3 标的分层展示用） */
  type?: string
  /** 星标关注：true 时进入 LLM watchedFocus 逐标的研判白名单（§10） */
  watched: boolean
}

/** 订阅方向配置（前端设置页 reactive 形态：核心字段必有值，sources 数组可空） */
export interface MarketSubscriptionDirection {
  key: MarketDirection | string
  label?: string
  /** 命中基准 secid（缺省用 DIRECTION_BENCHMARKS 内置映射） */
  benchmark?: string
  /** 方向级总开关：false 时手动触发跳过 */
  enabled?: boolean
  /** 标的池（§7 定稿对象数组，watchedFocus 白名单 = watched=true 派生） */
  symbols: MarketSymbol[]
  /** 行情源配置（透传 marketPull sources） */
  quoteSources: Array<Record<string, unknown>>
  /** 新闻源配置（透传 newsPull sources） */
  newsSources?: Array<Record<string, unknown>>
}

/** 订阅配置（前端 reactive form 与后端 zod 的公共形态；字段在 UI/落库侧均有缺省值） */
export interface MarketSubscription {
  /** 单笔金额上限（service 层收敛到档位） */
  maxAmount: number
  /** 邮件接收人（空数组 = 不推送） */
  mail: { to: string[] }
  /** 默认源开关清单 */
  sources: string[]
  /** 主源 key */
  primarySource: string
  directions: MarketSubscriptionDirection[]
}
