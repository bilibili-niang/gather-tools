/**
 * Share API — workManage.ts（作品管理后台，share_work 一行一部作品）
 *
 * 走 request 实例的「直接调用签名」+ reqResolve/reqToast（同 itemManage.ts 目标态）：
 * 失败 toast 后端 msg 并 resolve 为 null，调用方按 null 判失败。
 */
import { bridgeT, reqResolve } from "@pkg/utils";
import type { ResponseChain } from "@pkg/utils";
import request from "@/api/request";
import type {
  ShareWorkAdminRow,
  ShareWorkAdminDetail,
  ShareWorkAdminListParams,
  ShareWorkAdminListData,
  ShareWorkAdminUpdateInput,
} from "./types";

/** 作品管理列表（全量含隐藏，支持排序） */
export const adminListWorks = (
  params: ShareWorkAdminListParams,
): Promise<ResponseChain<ShareWorkAdminListData> | null> =>
  reqResolve(request("/api/admin/share/works", { params })).reqToast({
    showSuccess: false,
    errorMsg: bridgeT("api.share.workListFail", "获取作品列表失败"),
  });

/** 作品详情（含成员条目概要） */
export const adminGetWork = (id: string): Promise<ResponseChain<ShareWorkAdminDetail> | null> =>
  reqResolve(request(`/api/admin/share/works/${id}`)).reqToast({
    showSuccess: false,
    errorMsg: bridgeT("api.share.workDetailFail", "获取作品详情失败"),
  });

/** 编辑作品（标题/类型/显示状态；canonicalKey 不可编辑） */
export const adminUpdateWork = (
  id: string,
  data: ShareWorkAdminUpdateInput,
): Promise<ResponseChain<ShareWorkAdminRow> | null> =>
  reqResolve(request(`/api/admin/share/works/${id}`, { method: "put", data })).reqToast({
    showSuccess: false,
    errorMsg: bridgeT("api.share.workUpdateFail", "更新作品失败"),
  });

/** 作品显示/隐藏（status: 0=显示 / 1=隐藏） */
export const adminSetWorkStatus = (
  id: string,
  status: number,
): Promise<ResponseChain<ShareWorkAdminRow> | null> =>
  reqResolve(request(`/api/admin/share/works/${id}`, { method: "put", data: { status } })).reqToast({
    showSuccess: false,
    errorMsg: bridgeT("api.share.workStatusFail", "更新作品状态失败"),
  });
