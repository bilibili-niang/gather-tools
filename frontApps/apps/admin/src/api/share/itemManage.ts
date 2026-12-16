/**
 * Share API — itemManage.ts（2026-10-22 拆分自 index.ts，调用方经 index.ts re-export 零改动）
 */
import { bridgeT, reqResolve } from "@pkg/utils";
import type { ResponseChain } from "@pkg/utils";
import type { SearchableMetaSource, TmdbMetaSource } from "@pkg/config";
import request from "@/api/request";
import type { RequestPagination, PaginationData } from "@/api/request";
import type {
  ShareItemAdminRow,
  ShareItemAdminDetail,
  ShareItemAdminListParams,
  ShareItemAdminListData,
  ShareItemAdminUpdateInput,
} from "./types";
// ============ 条目管理（share_item 内容条目，后台管理） ============
// 注意：本节函数走 request 实例的「直接调用签名」request(url, config)——
// declare module 已把该签名增强为返回 ResponseData<T>（可赋给 reqResolve 入参 ApiResponse<T>）；
// 而 request.get(...) 的泛型默认返回 AxiosResponse，与 reqResolve 入参类型不符（全文件存量噪音）。
// 返回类型用 ResponseChain 精确标注，调用方 res?.isSuccess()/getData() 均有类型。
// 全部函数挂 .reqToast（目标态）：失败 toast 后端 msg 并 resolve 为 null（C03-b 调用方按 null 判失败，
// 原先更新/合并依赖 catch 展示后端 msg 的调用方需同步适配）。

/** 条目管理列表行（后台） */

/** 条目-资源关联边（成员资源） */

/** 条目详情（列表行 + 成员资源边） */

/** 条目管理列表查询入参 */

/** 条目管理列表返回（后端裸分页结构） */

/** 条目编辑入参（全字段选填，仅传需要修改的；genres 传数组） */

/** 条目管理列表 */
export const adminListShareItems = (
  params: ShareItemAdminListParams,
): Promise<ResponseChain<ShareItemAdminListData> | null> =>
  reqResolve(request("/api/admin/share/items", { params })).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.share.itemListFail', "获取条目列表失败"),
  });

/** 条目详情（含成员资源边） */
export const adminGetShareItem = (
  id: string,
): Promise<ResponseChain<ShareItemAdminDetail> | null> =>
  reqResolve(request(`/api/admin/share/items/${id}`)).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.share.itemDetailFail', "获取条目详情失败"),
  });

/**
 * 更新条目。失败统一 toast（含 409 同键冲突 msg「同键条目已存在，请改用合并」）并 resolve 为 null；
 * 调用方（C03-b 适配）按返回 null 判失败并保持编辑弹窗打开，不再走 catch 链路
 */
export const adminUpdateShareItem = (
  id: string,
  data: ShareItemAdminUpdateInput,
): Promise<ResponseChain<ShareItemAdminRow> | null> =>
  reqResolve(request(`/api/admin/share/items/${id}`, { method: "put", data })).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.share.itemUpdateFail', "更新条目失败"),
  });

/** 条目显示/隐藏（status: 0=显示 / 1=隐藏） */
export const adminSetShareItemStatus = (
  id: string,
  status: number,
): Promise<ResponseChain<ShareItemAdminRow> | null> =>
  reqResolve(request(`/api/admin/share/items/${id}/status`, { method: "post", data: { status } })).reqToast({
    successMsg: bridgeT(status === 0 ? 'api.share.itemShown' : 'api.share.itemHidden'),
    errorMsg: bridgeT('api.share.itemStatusFail', "更新条目状态失败"),
  });

/** 合并条目：把当前条目的全部资源关联移交给目标条目并删除当前条目 */
export const adminMergeShareItem = (
  id: string,
  targetId: string,
): Promise<ResponseChain<{ movedEdges: number; target: ShareItemAdminRow }> | null> =>
  reqResolve(
    request(`/api/admin/share/items/${id}/merge-into/${targetId}`, { method: "post" }),
  ).reqToast({
    showSuccess: false,
    errorMsg: bridgeT('api.share.itemMergeFail', "合并条目失败"),
  });

/** 删除条目（同时删除全部资源关联边） */
export const adminDeleteShareItem = (id: string): Promise<ResponseChain<null> | null> =>
  reqResolve(request(`/api/admin/share/items/${id}`, { method: "delete" })).reqToast({
    successMsg: bridgeT('api.share.itemDeleted', "条目已删除"),
    errorMsg: bridgeT('api.share.itemDeleteFail', "删除条目失败"),
  });

/** 解绑边：移除条目与单条资源的关联；条目再无关联资源时后端一并删除条目 */
export const adminDeleteShareItemEdge = (
  id: string,
  shareId: string,
): Promise<ResponseChain<{ edgeRemoved: boolean; itemRemoved: boolean }> | null> =>
  reqResolve(
    request(`/api/admin/share/items/${id}/edges/${shareId}`, { method: "delete" }),
  ).reqToast({
    // 成功不在此弹：单条删除由调用方提示、批量场景由调用方汇总一条，逐条弹会 N+1 刷屏
    showSuccess: false,
    errorMsg: bridgeT('api.share.itemUnlinkFail', "移除关联资源失败"),
  });

