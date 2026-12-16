/**
 * Share API — public.ts（2026-10-22 拆分自 index.ts，调用方经 index.ts re-export 零改动）
 */
import { bridgeT, reqResolve } from "@pkg/utils";
import type { ReqResolveResult, ResponseChain } from "@pkg/utils";
import type { SearchableMetaSource, TmdbMetaSource } from "@pkg/config";
import request from "@/api/request";
import type {
  RequestPagination,
  PaginationData,
} from "@/api/request";
import type {
  ShareItem,
  ListParams,
  ShareStats,
  SharePlatformOption,
  ShareLandingSummary,
  ShareSuggestItem,
  WorkCard,
  WorkListParams,
  WorkVersion,
  WorkVersions,
  ShareItemCard,
  ItemVersions,
  ItemVersionsAdmin,
  ShareRankItem,
} from "./types";
// ============ C 端公开 API ============

/** GET 数组参数按逗号拼接（后端 split(',') 解析；避免 axios 默认的 tagIds[] 格式） */
export const listShares = (
  params: ListParams,
): Promise<ResponseChain<PaginationData<ShareItem>> | null> =>
  reqResolve(
    request.get("/api/share/list", {
      params: {
        ...params,
        tagIds: params.tagIds?.join(","),
      },
    })
  ).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.share.listFail', "获取资源列表失败"),
  });

export const getShareDetail = (id: string): Promise<ResponseChain<ShareItem> | null> =>
  reqResolve(request.get(`/api/share/detail/${id}`)).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.share.detailFail', "获取资源详情失败"),
  });

/** 浏览上报（公开）：详情页/作品页实测浏览时显式 +1；调用方静默消费（计数失败不打扰用户）——
 * C 端高频计数上报，失败 toast 会打扰用户，例外保留裸 reqResolve（C03-a 申报） */
export const reportShareView = (id: string): ReqResolveResult<null> =>
  reqResolve(request.post(`/api/share/view/${id}`));

/** 资源统计（公开；落地页信任背书数字） */

export const getShareStats = (): Promise<ResponseChain<ShareStats> | null> =>
  reqResolve(request.get("/api/share/stats")).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.share.statsFail', "获取资源统计失败"),
  });

/** 平台筛选选项（公开；库内实际有资源的平台，动态生成筛选下拉） */

export const listSharePlatforms = (): Promise<ResponseChain<SharePlatformOption[]> | null> =>
  reqResolve(request.get("/api/share/platforms")).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.share.platformListFail', "获取平台列表失败"),
  });

/** 落地页聚合数据（公开，2026-09-29 首页提速）：统计+平台条一次拿齐，服务端 5 分钟缓存。
 * 「覆盖网盘平台」数字由 platforms.length 推导（与平台条同源，stats.platformCount 的
 * distinct 全口径含 OTHER，与平台条条数自相矛盾，不再下放） */

export const getShareLandingSummary = (): Promise<ResponseChain<ShareLandingSummary> | null> =>
  reqResolve(request.get("/api/share/landing-summary")).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.share.homeAggFail', "获取首页聚合数据失败"),
  });

/** 平台筛选选项（管理端，0925 用户需求：管理列表平台下拉动态化）：
 * 全量口径（不限状态/来源/树），与 C 端 /share/platforms（上架+有树）口径不同 */
export const adminListSharePlatforms = (): Promise<ResponseChain<SharePlatformOption[]> | null> =>
  reqResolve(request.get("/api/admin/share/platforms")).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.share.platformListFail', "获取平台列表失败"),
  });

// ============ R3 作品聚合 / R6 搜索建议 / R7 榜单（2026-09-10） ============

/** R6 搜索建议项 */

/** R6 搜索建议（输入防抖调用，最多 10 条，同名去重） */
export const suggestShares = (kw: string): Promise<ResponseChain<ShareSuggestItem[]> | null> =>
  reqResolve(request.get("/api/share/suggest", { params: { kw } })).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.share.suggestFail', "获取搜索建议失败"),
  });

/** R3 作品卡片（同 tmdbId 资源的代表行 + 版本计数） */


/** R3 作品聚合列表（公开） */
export const listWorks = (params: WorkListParams): Promise<ResponseChain<PaginationData<WorkCard>> | null> =>
  reqResolve(
    request.get("/api/share/works", {
      params: {
        ...params,
        // GET 数组按逗号拼接（同 listShares；避免 axios 默认的 tagIds[] 键格式后端取不到）
        tagIds: params.tagIds?.join(","),
      },
    })
  ).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.share.worksFail', "获取作品列表失败"),
  });

/** R3 作品版本行 */


/** R3 同一作品的全部资源版本（活链优先） */
export const getWorkVersions = (tmdbId: number): Promise<ResponseChain<WorkVersions> | null> =>
  reqResolve(request.get(`/api/share/works/${tmdbId}`)).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.share.workVersionsFail', "获取作品版本失败"),
  });

// ==================== item 化读路径（.docs/09-22 资源item化模型重构 步骤5）====================

/** 首页卡（0924 聚合粒度=影片）：一张卡 = 一部影片（同影片多季条目合一），
 * platform/versionCount/totalSize/viewCount 为成员资源聚合值，groupKey=影片键（去季） */

/** R3-item 条目聚合列表（公开，读 share_item） */
export const listItems = (params: WorkListParams): Promise<ResponseChain<PaginationData<ShareItemCard>> | null> =>
  reqResolve(
    request.get("/api/share/items", {
      params: {
        ...params,
        tagIds: params.tagIds?.join(","),
      },
    })
  ).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.share.moviesFail', "获取影片列表失败"),
  });

/** item 组版本行（与 WorkVersion 同构；0924 影片详情版：url/extractCode 供版本卡直跳网盘不下钻） */


/** R3-item 同一条目的全部资源版本（活链优先） */
export const getItemVersions = (groupKey: string): Promise<ResponseChain<ItemVersions> | null> =>
  reqResolve(request.get(`/api/share/items/versions/${encodeURIComponent(groupKey)}`)).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.share.movieVersionsFail', "获取影片版本失败"),
  });

/** 影片版本行·管理端口径（0925）：下架/无树成员可见，status=资源状态（0=上架 1=下架） */


/** 影片版本列表·管理端口径（work 页管理员网格数据源）：同 C 端键解析，放宽资源行口径 */
export const adminGetItemVersions = (key: string): Promise<ResponseChain<ItemVersionsAdmin> | null> =>
  reqResolve(request.get(`/api/admin/share/items/versions/${encodeURIComponent(key)}`)).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.share.movieVersionsFail', "获取影片版本失败"),
  });

/** R7 榜单行 */

/** R7 榜单（type=hot 热度榜 / weekly 近一周上新） */
export const getShareRank = (type: "hot" | "weekly", limit = 20): Promise<ResponseChain<ShareRankItem[]> | null> =>
  reqResolve(request.get("/api/share/rank", { params: { type, limit } })).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.share.rankFail', "获取榜单失败"),
  });

