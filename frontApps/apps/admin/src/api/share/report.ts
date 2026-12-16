/**
 * Share API — report.ts（2026-10-22 拆分自 index.ts，调用方经 index.ts re-export 零改动）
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
  ShareReportItem,
} from "./types";
// ============ 侵权投诉 API ============

/** 投诉记录（后台列表行） */

/** C 端提交侵权投诉（免登录接口：noToken + ignoreLogin） */
export const submitShareReport = (data: {
  reportShareId: string;
  reportType: "infringement";
  reason: string;
  contact?: string | null;
}): Promise<ResponseChain<{ id: string }> | null> =>
  reqResolve(
    request.post("/api/share/report", data, { noToken: true, ignoreLogin: true } as any),
  ).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.share.reportSubmitFail', "提交投诉失败"),
  });

/** 管理端投诉列表 */
export const adminListShareReports = (params: {
  current: number;
  size: number;
  status?: number;
  keyword?: string;
}): Promise<ResponseChain<PaginationData<ShareReportItem>> | null> =>
  reqResolve(request.get("/api/share/report/list", { params })).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.share.reportListFail', "获取投诉列表失败"),
  });

/** 管理端处理投诉（status: 1=已处理 2=已忽略） */
export const adminHandleShareReport = (data: {
  id: string;
  status: number;
  handleNote?: string;
}): Promise<ResponseChain<{ affected: number }> | null> =>
  reqResolve(request.post("/api/share/report/handle", data)).reqToast({
    successMsg: bridgeT('api.share.reportHandled', "处理成功"),
    errorMsg: bridgeT('api.share.reportHandleFail', "处理投诉失败"),
  });

/** 管理端批量处理投诉（status: 1=已处理 2=已忽略；同态/不存在自动跳过） */
export const adminBatchHandleShareReport = (data: {
  ids: string[];
  status: number;
  handleNote?: string;
}): Promise<ResponseChain<{ handled: number; skipped: number }> | null> =>
  reqResolve(
    request("/api/share/report/batch-handle", { method: "post", data })
  ).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.share.reportBatchHandleFail', "批量处理投诉失败"),
  });

/** 管理端投诉统计（待处理角标） */
export const getShareReportSummary = (): Promise<ResponseChain<{
  pending: number;
  handled: number;
  ignored: number;
  total: number;
}> | null> =>
  reqResolve(request.get("/api/share/report/summary")).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.share.reportStatsFail', "获取投诉统计失败"),
  });

