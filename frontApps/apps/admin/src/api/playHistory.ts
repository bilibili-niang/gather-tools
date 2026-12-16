/**
 * 播放记录 API（2026-10-15，全部登录态；未登录调用方不触发）
 */
import request from "./request";
import { bridgeT, reqResolve } from "@pkg/utils";

export interface PlayHistoryRow {
  id: string;
  shareId: string;
  fid: string;
  videoTitle: string;
  fileName: string;
  posterPath: string | null;
  platform: string;
  duration: number | null;
  position: number;
  updatedAt: string;
}

export interface PlayReportPayload {
  shareId: string;
  fid: string;
  videoTitle?: string;
  fileName?: string;
  posterPath?: string | null;
  platform?: string;
  duration?: number | null;
  position: number;
}

/** 心跳/终报 upsert（静默，不打断播放）——播放心跳高频上报，失败 toast 会刷屏，例外保留裸 request（C03-a 申报） */
export const reportPlayProgress = (data: PlayReportPayload) =>
  request<{ id: string }>({
    url: "/api/play-history/report",
    method: "post",
    data,
    ignoreLogin: true,
  });

/** 恢复进度查询（播放器打开时 seek 依据） */
export const getPlayProgress = (shareId: string, fid: string) =>
  reqResolve<{ position: number; duration: number | null } | null>(
    request({
      url: "/api/play-history/progress",
      method: "get",
      params: { shareId, fid },
      ignoreLogin: true,
    }),
  ).reqToast({ showSuccess: false, errorMsg: bridgeT('api.playHistory.progressFail', "获取播放进度失败") });

/** 历史页分页（updatedAt 倒序） */
export const listPlayHistory = (params: { current?: number; size?: number }) =>
  reqResolve<{ records: PlayHistoryRow[]; total: number; current: number; size: number }>(
    request({
      url: "/api/play-history/list",
      method: "get",
      params,
      ignoreLogin: true,
    }),
  ).reqToast({ showSuccess: false, errorMsg: bridgeT('api.playHistory.listFail', "获取播放历史失败") });

/** 全局未完成记录（继续观看置顶区块；独立接口，不影响历史页分页与时间线） */
export const listUnfinishedPlayHistory = () =>
  reqResolve<PlayHistoryRow[]>(
    request({ url: "/api/play-history/unfinished", method: "get", ignoreLogin: true })
  ).reqToast({ showSuccess: false, errorMsg: bridgeT('api.playHistory.unfinishedFail', "获取继续观看失败") });

/** 删除单条 */
export const removePlayHistory = (id: string) =>
  reqResolve<boolean>(
    request({
      url: `/api/play-history/${id}`,
      method: "delete",
      ignoreLogin: true,
    }),
  ).reqToast({ successMsg: bridgeT('api.playHistory.removed', "记录已删除"), errorMsg: bridgeT('api.playHistory.removeFail', "删除播放记录失败") });

/** 清空全部 */
export const clearPlayHistory = () =>
  reqResolve<number>(
    request({
      url: "/api/play-history",
      method: "delete",
      ignoreLogin: true,
    }),
  ).reqToast({ successMsg: bridgeT('api.playHistory.cleared', "播放记录已清空"), errorMsg: bridgeT('api.playHistory.clearFail', "清空播放记录失败") });
