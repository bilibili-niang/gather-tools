/**
 * Share API — jobs.ts（2026-10-22 拆分自 index.ts，调用方经 index.ts re-export 零改动）
 */
import { bridgeT, reqResolve } from "@pkg/utils";
import type { ResponseChain } from "@pkg/utils";
import type { SearchableMetaSource, TmdbMetaSource } from "@pkg/config";
import request from "@/api/request";
import type {
  RequestPagination,
  PaginationData,
} from "@/api/request";
import type {
  TmdbMeta,
  ExcelImportJobStart,
  LinkCheckJobStart,
  LinkCheckParams,
  TmdbSearchResult,
  MetaSearchAllResult,
  ManualBindItem,
  TmdbCustomBindInput,
  ShareFilePlayUrl,
  QuarkPlayConfigStatus,
} from "./types";
// ============ 链接健康检测 API ============


/** 检测任务汇总（WS share:link-check:{jobId}:finished 事件负载） */

/** 单条检测进度（WS share:link-check:{jobId}:progress 事件负载） */

/** 触发检测的同步响应（进度走 WS，不在 HTTP 里等结果） */



export const adminLinkCheck = (
  data: LinkCheckParams,
): Promise<ResponseChain<LinkCheckJobStart> | null> =>
  reqResolve(request.post("/api/share/link-check", data)).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.share.jobLinkCheckFail', "发起链接检测失败"),
  });

// ============ 文件树刷新（异步任务 + WS 进度，2026-09-12） ============

/** 单条文件树刷新结果（WS share:file-tree-refresh:{jobId}:progress.item） */

/** 刷新任务汇总（WS share:file-tree-refresh:{jobId}:finished 事件负载） */

/** 单条刷新进度（WS share:file-tree-refresh:{jobId}:progress 事件负载） */

/** 触发文件树刷新：只更新 fileTree 列，不触碰链接健康字段（进度走 WS） */
export const adminRefreshFileTree = (
  ids: string[],
): Promise<ResponseChain<LinkCheckJobStart> | null> =>
  reqResolve(request.post("/api/share/file-tree/refresh", { ids })).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.share.jobTreeRefreshFail', "发起文件树刷新失败"),
  });

/** 按队列补 fid：scope=noFid 定量重爬有树缺 fid 的夸克资源（在线播放配套，进度走 WS） */
export const adminBackfillFid = (
  limit = 200,
  concurrency = 4,
): Promise<ResponseChain<LinkCheckJobStart> | null> =>
  reqResolve(
    request.post("/api/share/file-tree/refresh", { scope: "noFid", limit, concurrency }),
  ).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.share.jobFidFillFail', "发起 fid 补齐任务失败"),
  });

// ============ TMDB 批量匹配（异步任务 + WS 进度） ============

/** 单条匹配进度（WS share:tmdb-enrich:{jobId}:progress 事件负载） */

/** 任务结束汇总（WS share:tmdb-enrich:{jobId}:finished 事件负载） */

export const adminTmdbEnrichByIds = (ids: string[]): Promise<ResponseChain<LinkCheckJobStart> | null> =>
  reqResolve(request.post("/api/admin/share/tmdb-enrich/batch-ids", { ids })).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.share.jobTmdbBatchFail', "发起 TMDB 批量刮削失败"),
  });

/** 批量重匹配（异步任务 + WS 进度；forceRematch=true 才覆盖 manualMatch 锁定资源） */
export const adminTmdbRematchBatch = (
  ids: string[],
  forceRematch = false,
): Promise<ResponseChain<LinkCheckJobStart> | null> =>
  reqResolve(request.post("/api/admin/share/tmdb-rematch/batch", { ids, forceRematch })).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.share.jobRematchBatchFail', "发起批量重匹配失败"),
  });

/** 后台单条立即刮削（source=tmdb 走精细匹配；anilist/bangumi 按标题取首条结果） */
export const adminMetaEnrichOne = (
  id: string,
  source: TmdbMetaSource = "tmdb"
): Promise<ResponseChain<TmdbMeta> | null> =>
  reqResolve(
    request.post(`/api/admin/share/meta-enrich/${id}`, null, {
      params: { source },
    })
  ).reqToast({ showSuccess: false, errorMsg: bridgeT('api.share.jobSingleEnrichFail', "触发单条刮削失败") });

// ============ 手动匹配影视信息（2026-09-07；2026-09-09 泛化多来源 tmdb/bangumi；2026-09-12 全平台并行搜索 + 自定义匹配） ============

/** 影视元数据来源（2026-10-09 收口：类型派生自 @pkg/config META_SOURCES 前端真源，此处再导出保持既有 import 路径） */
export type { TmdbMetaSource, SearchableMetaSource } from "@pkg/config";

/** 影视搜索结果项（来源平台已归一化） */

/** 影视搜索结果 */

/** 搜索影视条目（source 缺省 tmdb；bangumi 忽略 type） */
export const adminTmdbSearch = (params: {
  query: string;
  type?: "movie" | "tv";
  page?: number;
  source?: TmdbMetaSource;
}): Promise<ResponseChain<TmdbSearchResult> | null> =>
  reqResolve(
    request.get("/api/admin/share/meta-search", { params })
  ).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.share.metaSearchFail', "搜索影视信息失败"),
  });

/** 全平台并行搜索的单来源结果（ok=false 时 error 有值且 results 为空） */

/** 全平台并行搜索结果（键=可搜索来源） */

/** 全平台并行搜索影视条目（不指定来源/类型，一次搜全部平台；单来源失败不影响整体） */
export const adminTmdbSearchAll = (params: {
  query: string;
  page?: number;
}): Promise<ResponseChain<MetaSearchAllResult> | null> =>
  reqResolve(
    request.get("/api/admin/share/meta-search-all", { params })
  ).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.share.metaSearchAllFail', "全平台搜索影视信息失败"),
  });

/** 作品卡右键重匹配：LLM 识别结果 + 作品组资源/绑定边 */
export interface WorkTmdbIdentifyResult {
  workKey: string | null;
  shareIds: string[];
  edges: Array<{
    id: string;
    itemId: string;
    shareId: string;
    evidence: unknown;
    contentConfidence: number | null;
    status: number;
  }>;
  shareId: string;
  title: string | null;
  tmdbMeta: TmdbMeta | null;
  identification: {
    query: string;
    mediaType: "movie" | "tv";
    confidence: number;
    evidence: string[];
    reason: string;
    source: "llm" | "fallback";
  };
}

/** 重匹配写回字段勾选（未列出的字段保持原值） */
export interface RebindFieldMask {
  item?: string[];
  edge?: string[];
  share?: string[];
}

export interface RebindEdgePatch {
  edgeId: string;
  shareId?: string;
  evidence?: { paths?: string[]; sizeHint?: string; manual?: boolean } | null;
  contentConfidence?: number | null;
  status?: number;
}

/** 步骤 1：LLM 识别标准片名（只识别不写库，同时解析作品组资源与边） */
export const adminWorkTmdbIdentify = (data: {
  groupKey?: string;
  shareId?: string;
}): Promise<ResponseChain<WorkTmdbIdentifyResult> | null> =>
  reqResolve(request.post("/api/admin/share/work/tmdb-identify", data)).reqToast({
    showSuccess: false,
    errorMsg: bridgeT("api.share.tmdbIdentifyFail", "片名识别失败"),
  });

/** 步骤 2：按 fieldMask 勾选写回作品与网盘资源绑定（事务化） */
export const adminMetaRebind = (data: {
  shareIds: string[];
  items: ManualBindItem[];
  fieldMask: RebindFieldMask;
  edgePatches?: RebindEdgePatch[];
  purgeForeignWorks?: boolean;
  manualMatch?: boolean;
  overwriteShareTitle?: boolean;
  searchQuery?: string;
}): Promise<ResponseChain<any> | null> =>
  reqResolve(request.post("/api/admin/share/meta-rebind", data)).reqToast({
    successMsg: bridgeT("api.share.rebindOk", "TMDB 重匹配已应用"),
    errorMsg: bridgeT("api.share.rebindFail", "TMDB 重匹配失败"),
  });

/** 手动绑定选中项（搜索结果；items[0]=主匹配=资源身份断言，其余=附加作品边） */

/** 手动绑定影视条目（2026-10-03 多选：一次绑定多个选中项，首位写资源主身份） */
export const adminTmdbManualBind = (data: {
  shareId: string;
  items: ManualBindItem[];
  /** 绑定后移除选中集合之外的关联边（判定为误配时勾选，合集资源不传） */
  purgeForeignWorks?: boolean;
}): Promise<ResponseChain<TmdbMeta> | null> =>
  reqResolve(
    request.post("/api/admin/share/meta-manual-bind", data)
  ).reqToast({
    successMsg: bridgeT('api.share.manualBindOk', "手动绑定成功"),
    errorMsg: bridgeT('api.share.manualBindFail', "手动绑定失败"),
  });

/** 设主绑定：把资源已挂载条目断言为资源主身份（tmdbMeta/manualMatch 写入，标题跟随该作品，不动归属边） */
export const adminSetPrimaryItem = (data: {
  shareId: string;
  itemId: string;
}): Promise<ResponseChain<TmdbMeta> | null> =>
  reqResolve(
    request.post("/api/admin/share/meta-set-primary", data)
  ).reqToast({
    successMsg: bridgeT('api.share.primarySetOk', "已设为主绑定"),
    errorMsg: bridgeT('api.share.primarySetFail', "设置主绑定失败"),
  });

/** 自定义匹配信息入参（title/mediaType 必填，其余选填） */

/** 自定义匹配影视信息（手工填写元数据直接绑定，source=custom，绑定后自动匹配跳过） */
export const adminTmdbCustomBind = (
  data: TmdbCustomBindInput & { shareId: string; purgeForeignWorks?: boolean }
): Promise<ResponseChain<TmdbMeta> | null> =>
  reqResolve(
    request.post("/api/admin/share/meta-custom-bind", data)
  ).reqToast({
    successMsg: bridgeT('api.share.customBindOk', "自定义匹配成功"),
    errorMsg: bridgeT('api.share.customBindFail', "自定义匹配失败"),
  });

/** 解除影视信息绑定 */
export const adminTmdbUnbind = (data: {
  shareId: string;
}): Promise<ResponseChain<any> | null> =>
  reqResolve(request.post("/api/admin/share/meta-unbind", data)).reqToast({
    successMsg: bridgeT('api.share.unboundOk', "已解除绑定"),
    errorMsg: bridgeT('api.share.unbindFail', "解除绑定失败"),
  });

// ============ 条目批量 TMDB 刮削（.docs/09-29/条目批量TMDB刮削需求.md） ============

/** 条目批量 TMDB 刮削（异步任务，进度经 WS share:item-enrich:{jobId}:* 推送） */
export const adminEnrichShareItems = (ids: string[]): Promise<ResponseChain<ExcelImportJobStart> | null> =>
  reqResolve(request.post("/api/admin/share/items/enrich", { ids })).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.share.jobItemBatchFail', "发起条目批量刮削失败"),
  });

// ============ 条目 LLM 识别并匹配（.docs/12-10/条目页LLM识别并匹配方案.md） ============

/** 单条进度 summary（WS share:item-enrich:{jobId}:progress，按 msgKey 区分于普通刮削） */
export interface ItemLlmMatchProgress {
  matched: number;
  merged: number;
  notFound: number;
  skipped: number;
  failed: number;
}

/** 任务结束汇总（WS share:item-enrich:{jobId}:finished） */
export interface ItemLlmMatchFinished extends ItemLlmMatchProgress {
  total: number;
}

/** 条目 LLM 识别并匹配（异步任务，纠正标题 + TMDB 匹配 + 撞键合并；上限 50） */
export const adminItemLlmMatch = (ids: string[]): Promise<ResponseChain<ExcelImportJobStart> | null> =>
  reqResolve(request.post("/api/admin/share/items/llm-match", { ids })).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.share.jobItemLlmMatchFail', "发起 LLM 识别并匹配失败"),
  });



/** 夸克分享文件在线播放地址（转存直链方案：直连 CDN 优先，流代理降级） */

/** 取夸克分享内指定文件的在线播放地址（m3u8；未配置 quark_play_cookie 时后端明确报错） */
export const adminGetFilePlayUrl = (
  shareId: string,
  fid: string,
): Promise<ResponseChain<ShareFilePlayUrl> | null> =>
  reqResolve(
    request.get(`/api/share/file-tree/play-url/${shareId}`, { params: { fid } }),
  ).reqToast({ showSuccess: false, errorMsg: bridgeT('api.share.playUrlFail', "获取在线播放地址失败") });

/** 夸克播放 cookie 配置状态（GET 脱敏回显） */

/** 读夸克播放 cookie 配置（cookie 脱敏，不回全量） */
export const adminGetQuarkPlayConfig = (): Promise<ResponseChain<QuarkPlayConfigStatus> | null> =>
  reqResolve(request.get("/api/admin/share/quark-play-config")).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.share.quarkConfigFail', "获取夸克播放配置失败"),
  });

/** 保存夸克播放登录 cookie（全量替换；浏览器 F12 复制整串） */
export const adminSaveQuarkPlayConfig = (cookie: string): Promise<ResponseChain<QuarkPlayConfigStatus> | null> =>
  reqResolve(request.put("/api/admin/share/quark-play-config", { cookie })).reqToast({
    successMsg: bridgeT('api.share.quarkCookieSaved', "夸克播放 cookie 已保存"),
    errorMsg: bridgeT('api.share.quarkConfigSaveFail', "保存夸克播放配置失败"),
  });

