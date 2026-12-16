/**
 * Pan Crawl API 客户端
 *
 * 网盘资源爬取管理接口
 */

import { bridgeT, reqResolve } from "@pkg/utils";
import type { ResponseChain } from "@pkg/utils";
import request from "@/api/request";
import type {
  RequestPagination,
  PaginationData,
} from "@/api/request";

export interface PanCrawlTaskItem {
  id: string;
  mode: string;
  status: string;
  keywordLimit: number | null;
  pageLimit: number | null;
  searchSuffix: string | null;
  totalKeywords: number;
  processedKeywords: number;
  successCount: number;
  failCount: number;
  panLinkCount: number;
  extractedCount: number;
  importedCount: number;
  duplicateCount: number;
  providerId: string | null;
  keywordSources: string[] | null;
  doubanTags: string[] | null;
  cooldownDays: number | null;
  autoImport: boolean;
  remark: string | null;
  errorMessage: string | null;
  keywords?: string[] | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  finishedAt: string | null;
}

export interface PanCrawlTaskProgress {
  taskId: string;
  status: string;
  totalKeywords: number;
  processedKeywords: number;
  successCount: number;
  failCount: number;
  panLinkCount: number;
  extractedCount: number;
  importedCount: number;
  duplicateCount: number;
  updatedAt: string;
}

export interface PanCrawlResourceItem {
  id: string;
  taskId: string | null;
  title: string;
  url: string;
  platform: string;
  source: string | null;
  searchQuery: string | null;
  sourceType: string;
  status: number;
  urlHash: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreatePanCrawlTaskParams {
  mode: "auto" | "manual";
  keywords?: string[];
  pageLimit?: number;
  searchSuffix?: string;
  remark?: string;
  keywordSources?: Array<"douban" | "maoyan">;
  doubanTags?: Array<"热门" | "高分" | "电视剧" | "综艺">;
  // 2026-09-09 传参简化：keywordLimit/enableAutoKeyword/providerId/cooldownDays/autoImport 已从接口摘除
  // （keywordLimit 写死 20、cooldownDays 写死 10 天、providerId 恒走默认、爬取数据始终入库）
  // 2026-09-29 分类体系退役：categoryId 入参同步摘除
}

export interface TaskListParams extends Partial<RequestPagination> {
  keyword?: string;
  status?: string;
  mode?: string;
}

export interface ResourceListParams extends Partial<RequestPagination> {
  keyword?: string;
  platform?: string;
  source?: string;
  taskId?: string;
}

export const listPanCrawlTasks = (
  params: TaskListParams = {},
): Promise<ResponseChain<PaginationData<PanCrawlTaskItem>> | null> =>
  reqResolve(request.get("/api/pan-crawl/task", { params })).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.panCrawl.listFail', "获取爬取任务列表失败"),
  });

export const createPanCrawlTask = (
  data: CreatePanCrawlTaskParams,
): Promise<ResponseChain<PanCrawlTaskItem> | null> =>
  reqResolve(request.post("/api/pan-crawl/task", data)).reqToast({
    successMsg: bridgeT('api.panCrawl.created', "爬取任务已创建"),
    errorMsg: bridgeT('api.panCrawl.createFail', "创建爬取任务失败"),
  });

export const getPanCrawlTask = (
  taskId: string,
): Promise<ResponseChain<PanCrawlTaskItem> | null> =>
  reqResolve(request.get(`/api/pan-crawl/task/${taskId}`)).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.panCrawl.detailFail', "获取爬取任务详情失败"),
  });

// 注意：本接口被 store/pan-crawl.ts startProgressPolling 以 setInterval(3s) 轮询，
// 失败 toast 有刷屏风险（C03-a 例外申报：现状已挂 toast，为不引入 reject 语义变化而保持，
// 若实际刷屏建议后续加静默开关并由调用方适配）
export const getPanCrawlTaskProgress = (
  taskId: string,
): Promise<ResponseChain<PanCrawlTaskProgress> | null> =>
  reqResolve(request.get(`/api/pan-crawl/task/${taskId}/progress`)).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.panCrawl.progressFail', "获取任务进度失败"),
  });

export const listPanCrawlResources = (
  params: ResourceListParams,
): Promise<ResponseChain<PaginationData<PanCrawlResourceItem>> | null> =>
  reqResolve(request.get("/api/pan-crawl/resource", { params })).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.panCrawl.resourcesFail', "获取爬取资源列表失败"),
  });
