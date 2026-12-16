/**
 * 市场情报 API 客户端（市场情报自动化 Workflow，需求 §7）
 * 后端契约：backend controller/Market/MarketController.ts（11 端点；recognize/universe P2 501 占位）
 * 范式对齐 api/cron/index.ts：reqResolve + reqToast（列表读取 showSuccess:false 防双弹）
 * 行结构/枚举/订阅 DTO 真源自 2026-11-19 迁入 @zandian/contracts（P1 契约化批次），
 * 此处 re-export 维持既有 import 路径零改动。
 */
import request from "@/api/request";
import { bridgeT, reqResolve } from "@pkg/utils";
import type { ResponseChain } from "@pkg/utils";
import type { PaginationData } from "@/api/request";
import type {
  MarketQuoteRow,
  MarketNewsRow,
  MarketOutlookRow,
  MarketSymbol,
  MarketSubscription,
  MarketSubscriptionDirection
} from "@zandian/contracts";

export type {
  MarketQuoteRow,
  MarketNewsRow,
  MarketOutlookRow,
  MarketSymbol,
  MarketSubscription,
  MarketSubscriptionDirection
};

// ============ 类型定义（本文件专属：contracts 未覆盖的派生形态） ============

export interface HitSummary {
  total: number;
  hitCount: number;
  missCount: number;
  /** buy/reduce 尚未到期回填的行数（hold 观望行不计入——hit 恒 null 永不回填） */
  pendingCount: number;
  /** hold 观望行数（hit 恒 null，不判胜负；2026-11-19 从 pendingCount 拆出） */
  holdCount: number;
  /** %，无已判轮次时 null */
  hitRate: number | null;
}

export interface HitTimelineItem {
  tradeDate: string;
  slot: string;
  action: string;
  conviction: string;
  amountSuggestion: number | null;
  actualChangePct: number | null;
  hit: boolean | null;
}

export interface SymbolCandidate {
  code: string;
  name: string;
  company: string | null;
  manager: string | null;
  category: string | null;
  jp: string | null;
}

export interface MarketRunResult {
  direction: string;
  ok: boolean;
  detail: Record<string, any>;
}

// ============ 行情 ============
// 行情/新闻列表页已迁 useSearchTable 直连 requestURL（.docs/11-12/代码审查问题修复需求.md P1/P2），
// fetchQuoteDaily / fetchQuoteSources / fetchMarketNews 与 MarketQuoteQuery / MarketSourceMeta
// 随页面迁移删除（全仓无消费方，禁死代码）

/** 标的近 10 日日线快照（标的详情弹窗 A 区；tradeDate DESC 取最新一行，records=[] = 该标的未采集） */
export const fetchQuoteDailySnapshot = (symbol: string): Promise<ResponseChain<PaginationData<MarketQuoteRow>> | null> => {
  const now = Date.now();
  const dateOf = (offsetDays: number) => new Date(now + offsetDays * 86400 * 1000 + 8 * 3600 * 1000).toISOString().slice(0, 10);
  return reqResolve(request.get("/api/market/quote/daily", { params: { symbol, dateFrom: dateOf(-10), dateTo: dateOf(0), current: 1, size: 1 } })).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.market.dailySnapshotFail', "日线快照获取失败")
  });
};

// ============ 新闻 / 研判 ============

export const fetchOutlookList = (params: {
  direction?: string;
  current?: number;
  size?: number;
}): Promise<ResponseChain<PaginationData<MarketOutlookRow>> | null> =>
  reqResolve(request.get("/api/market/outlook", { params })).reqToast({ showSuccess: false, errorMsg: bridgeT('api.market.outlookListFail', "获取研判列表失败") });

// ============ 命中统计 ============

export const fetchHitStats = (params: {
  direction: string;
  days?: number;
}): Promise<ResponseChain<{ summary: HitSummary; timeline: HitTimelineItem[] }> | null> =>
  reqResolve(request.get("/api/market/hit-stats", { params })).reqToast({ showSuccess: false, errorMsg: bridgeT('api.market.hitStatsFail', "获取命中统计失败") });

/** 命中率分桶（T0-4：action×conviction×direction + 随机基准对照） */
export interface HitBucketStat {
  total: number;
  hitCount: number;
  missCount: number;
  hitRate: number | null;
}
export interface HitBuckets {
  direction: string;
  baselineRandom: number;
  byAction: Record<string, HitBucketStat>;
  byConviction: Record<string, HitBucketStat>;
  byDirection: Record<string, HitBucketStat>;
}
export const fetchHitBuckets = (params: { direction: string }): Promise<ResponseChain<HitBuckets> | null> =>
  reqResolve(request.get("/api/market/hit-stats/buckets", { params })).reqToast({ showSuccess: false, errorMsg: bridgeT('api.market.bucketStatsFail', "获取分桶统计失败") });

// ============ 订阅配置 ============

export const getSubscription = (): Promise<ResponseChain<MarketSubscription> | null> =>
  reqResolve(request.get("/api/market/subscription")).reqToast({ showSuccess: false, errorMsg: bridgeT('api.market.subscriptionGetFail', "读取订阅配置失败") });

export const putSubscription = (data: MarketSubscription): Promise<ResponseChain<MarketSubscription> | null> =>
  reqResolve(request.put("/api/market/subscription", data)).reqToast({ successMsg: bridgeT('api.market.subscriptionSaved', "订阅配置已保存"), errorMsg: bridgeT('api.market.subscriptionSaveFail', "保存订阅配置失败") });

// ============ 标的池 ============

export const searchSymbols = (keyword: string, pageSize = 10): Promise<ResponseChain<SymbolCandidate[]> | null> =>
  reqResolve(request.get("/api/market/symbol/search", { params: { keyword, pageSize } })).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.market.suggestFail', "联想搜索失败")
  });

// ============ 移动端自选（2026-11-10） ============

export interface SymbolQuote {
  symbol: string;
  name: string;
  price: number;
  changePct: number;
  tradeDate: string;
}

export interface FundHoldingItem {
  code: string;
  name: string;
  ratioPct: number | null;
  price: number | null;
  changePct: number | null;
}

export interface FundHoldings {
  code: string;
  name: string | null;
  reportDate: string | null;
  holdings: FundHoldingItem[];
}

/** 标的实时报价（腾讯批量，codes=sh588000,sz159915 形态，逗号分隔） */
export const fetchSymbolQuote = (codes: string[]): Promise<ResponseChain<SymbolQuote[]> | null> =>
  reqResolve(request.get("/api/market/symbol/quote", { params: { codes: codes.join(",") } })).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.market.quoteFail', "实时报价获取失败")
  });

/** 基金持仓穿透（季报前十大 + 持仓股当日行情；code 为 6 位基金代码） */
export const fetchSymbolHoldings = (code: string): Promise<ResponseChain<FundHoldings> | null> =>
  reqResolve(request.get(`/api/market/symbol/${code}/holdings`)).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.market.positionFail', "持仓穿透获取失败")
  });

// ============ 标的区间涨跌统计（2026-11-11 悬浮窗需求） ============

export interface SymbolRangeStat {
  key: string;
  label: string;
  /** false = 数据不足（新上市标的），changePct 缺省 */
  sufficient: boolean;
  startDate?: string;
  endDate?: string;
  changePct: number | null;
}

export interface SymbolHistoryStats {
  symbol: string;
  secid: string;
  name: string;
  latest: { date: string; close: number | null };
  /** 近一年日线收盘序列（不足一年为全部；sparkline 用） */
  series: Array<{ date: string; close: number | null }>;
  ranges: SymbolRangeStat[];
}

/** 标的多区间涨跌（hover 悬浮窗数据源；东财日 K 全历史，后端当日缓存） */
export const fetchSymbolHistoryStats = (code: string): Promise<ResponseChain<SymbolHistoryStats> | null> =>
  reqResolve(request.get(`/api/market/symbol/${code}/history-stats`)).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.market.rangeStatsFail', "区间统计获取失败")
  });

// ============ 事件影响时间轴（2026-11-10） ============

export interface EventImpactRow {
  id: number;
  tradeDate: string;
  analyzedAt: string;
  impact: string;
  direction: string;
  targets: string[];
  events: string[];
  targetsSnapshot: Array<{ symbol: string; name: string; changePct: number | null }> | null;
  /** 后验追踪（2026-11-11 B1）：T+1/T+3/T+5 交易日标的涨跌；[] = 无关联标的，null = 未回填 */
  followT1: Array<{ symbol: string; name: string; changePct: number }> | null;
  followT3: Array<{ symbol: string; name: string; changePct: number }> | null;
  followT5: Array<{ symbol: string; name: string; changePct: number }> | null;
  analysis: string | null;
  /** 判定 prompt 版本（v1/v2，2026-11-16 详情弹窗 A 区徽章；列表响应本就全行返回，补声明） */
  promptVersion: string | null;
  /** 幅度命中分档 strong/normal/weak/miss/flat（T+1 回填计算，D 区徽章） */
  hitLevel: string | null;
  /** 来源工作流 run id（F 区溯源跳转；null = 无运行记录） */
  sourceRunId: number | null;
  /** 后验回填时间戳（null = 未回填） */
  followFilledAt: string | null;
}

/** 事件详情（GET /market/events/:id/detail，.docs/11-16/事件详情弹窗需求.md §6） */
export interface EventImpactDetail {
  impact: EventImpactRow;
  /** events 标题精确匹配 market_news 的原文（联率约 50%，匹配不到 = []） */
  news: Array<{
    id: number;
    title: string;
    source: string;
    url: string | null;
    publishedAt: string | null;
    summary: string | null;
    multiSourceConfirmed: boolean;
  }>;
}

export interface EventSummaryBucket {
  bucket: string;
  startAt: string;
  endAt: string;
  total: number;
  high: number;
  medium: number;
  low: number;
  bullish: number;
  bearish: number;
  neutral: number;
}

export interface EventImpactsPage {
  records: EventImpactRow[];
  total: number;
  current: number;
  size: number;
}

export type EventGranularity = "day" | "week" | "month" | "quarter" | "year";

/** 事件影响分页（明细；date 或 start/end 范围二选一，impact/direction/symbol 可选；symbol=B2 标的维度） */
export const fetchEventImpacts = (params: {
  date?: string;
  start?: string;
  end?: string;
  impact?: string;
  direction?: string;
  symbol?: string;
  current?: number;
  size?: number;
}): Promise<ResponseChain<EventImpactsPage> | null> =>
  reqResolve(request.get("/api/market/events", { params })).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.market.eventQueryFail', "事件查询失败")
  });

/** 事件影响周期聚合（granularity 五粒度；before 游标加载更早） */
export const fetchEventSummary = (params: {
  granularity: EventGranularity;
  before?: string;
  limit?: number;
}): Promise<ResponseChain<EventSummaryBucket[]> | null> =>
  reqResolve(request.get("/api/market/events/summary", { params })).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.market.eventAggFail', "事件聚合查询失败")
  });

/** 事件详情弹窗（全行 + 关联原文；404 走 isSuccess=false，reqToast 统一提示） */
export const fetchEventDetail = (id: number): Promise<ResponseChain<EventImpactDetail> | null> =>
  reqResolve(request.get(`/api/market/events/${id}/detail`)).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.market.eventDetailFail', "事件详情获取失败")
  });

// ============ 手动触发 ============

export const runMarket = (data?: { directionKey?: string; slot?: "am" | "pm" }): Promise<
  ResponseChain<{ slot: string; results: MarketRunResult[] }> | null
> => reqResolve(request.post("/api/market/run", data)).reqToast({ successMsg: bridgeT('api.market.collectTriggered', "已触发采集"), errorMsg: bridgeT('api.market.triggerFail', "触发失败") });

// ============ 黄金行情（.docs/11-12/黄金行情监听需求.md M1） ============

/** 黄金快照行（sourceType: sgx=上金所品种 | bank=银行积存金 | sinaFutures=期货主连，M7 新浪源） */
export interface GoldQuoteRow {
  id: number;
  sourceType: "sgx" | "bank" | "sinaFutures";
  sourceId: string;
  productName: string | null;
  latestPrice: number | null;
  buyPrice: number | null;
  sellPrice: number | null;
  prevClose: number | null;
  changeAmt: number | null;
  changePct: number | null;
  tradeDate: string;
  pullTime: string;
}

export interface GoldAlertRow {
  id: number;
  sourceId: string;
  productName: string | null;
  tradeDate: string;
  prevPrice: number | null;
  currPrice: number | null;
  changeAmt: number | null;
  changePct: number | null;
  direction: "up" | "down";
  createdAt: string;
}

/** 盘中细粒度 bar 行（hour/minute K 线，barTime = K 线起点北京墙钟） */
export interface GoldBarRow {
  barTime: string;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  volume: number | null;
  amount: number | null;
}

/** 细粒度粒度档（源端回补深度实测 2026-11-18）：day 日线（全历史至 2004 年）| hour 小时线 / min5 五分钟线（约 13 天）| minute 分钟线（约 2 天） */
export type GoldGranularity = "day" | "hour" | "min5" | "minute";

/** 当日（默认最新交易日）全品种快照 */
export const fetchGoldQuotes = (params?: { tradeDate?: string }): Promise<ResponseChain<{ records: GoldQuoteRow[]; tradeDate: string | null }> | null> =>
  reqResolve(request.get("/api/market/gold/quotes", { params })).reqToast({ showSuccess: false, errorMsg: bridgeT('api.market.goldSnapshotFail', "获取黄金快照失败") });

/** 品种清单（走势图下拉） */
export const fetchGoldSources = (): Promise<ResponseChain<{ records: Array<{ sourceType: string; sourceId: string; productName: string | null }> }> | null> =>
  reqResolve(request.get("/api/market/gold/sources")).reqToast({ showSuccess: false, errorMsg: bridgeT('api.market.goldSourcesFail', "获取黄金品种失败") });

/** 细粒度序列（走势四粒度：day/hour/min5/minute） */
export const fetchGoldBars = (params: { sourceId: string; granularity: GoldGranularity; dateFrom?: string; dateTo?: string; size?: number }): Promise<ResponseChain<{ records: GoldBarRow[]; granularity: GoldGranularity; total: number }> | null> =>
  reqResolve(request.get("/api/market/gold/bars", { params })).reqToast({ showSuccess: false, errorMsg: bridgeT('api.market.goldBarsFail', "获取黄金细粒度序列失败") });

/** 阈值异动记录（分页） */
export const fetchGoldAlerts = (params?: { current?: number; size?: number }): Promise<ResponseChain<PaginationData<GoldAlertRow>> | null> =>
  reqResolve(request.get("/api/market/gold/alerts", { params })).reqToast({ showSuccess: false, errorMsg: bridgeT('api.market.goldAlertsFail', "获取黄金告警失败") });

/** 手动触发一轮抓取（入库 + 阈值判定 + 细粒度 K 线） */
export const pullGoldQuotes = (): Promise<ResponseChain<{ okCount: number; failCount: number; sourceStatus: Record<string, string>; total: number; intradayRows: number }> | null> =>
  reqResolve(request.post("/api/market/gold/pull")).reqToast({ successMsg: bridgeT('api.market.goldFetched', "黄金行情抓取完成"), errorMsg: bridgeT('api.market.goldFetchFail', "抓取失败") });

// ============ LLM 用量台账（T2-12） ============

export interface LlmUsageToday {
  date: string;
  calls: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costEstimate: number;
  byProvider: Record<string, { calls: number; totalTokens: number }>;
}
export const fetchLlmUsageToday = (): Promise<ResponseChain<LlmUsageToday> | null> =>
  reqResolve(request.get("/api/llm/usage/today")).reqToast({ showSuccess: false, errorMsg: bridgeT('api.market.llmUsageFail', "获取 LLM 用量失败") });

/** 黄金新闻行（M4：全源新闻关键词过滤流） */
export interface GoldNewsRow {
  id: number;
  title: string;
  summary: string | null;
  source: string;
  url: string | null;
  publishedAt: string | null;
  multiSourceConfirmed: boolean;
}
export const fetchGoldNews = (params?: { current?: number; size?: number; tradeDate?: string }): Promise<ResponseChain<PaginationData<GoldNewsRow> & { keywords: string[] }> | null> =>
  reqResolve(request.get("/api/market/gold/news", { params })).reqToast({ showSuccess: false, errorMsg: bridgeT('api.market.goldNewsFail', "获取黄金消息失败") });
