/**
 * 消息盒子 API 客户端（0925）
 *
 * 后台异步任务（链接检测 / TMDB 匹配 / 文件树刷新）的开始与结束回执，
 * 全部接口按登录人隔离（后端 ctx.decode.id 圈数据）。
 */

import { bridgeT, reqResolve } from "@pkg/utils";
import type { ResponseChain } from "@pkg/utils";
import request from "@/api/request";
// 类型/键集真源在 @zandian/contracts（总案 P3：message 域单一真源），此处仅 re-export 维持 import 路径不变
import {
  MESSAGE_TYPE_LABELS as CONTRACT_MESSAGE_TYPE_LABELS,
  type UserMessageItem
} from "@zandian/contracts";

export const MESSAGE_TYPE_LABELS: Record<string, string> = CONTRACT_MESSAGE_TYPE_LABELS;
export type { UserMessageItem } from "@zandian/contracts";

export interface UserMessageListData {
  records: UserMessageItem[];
  total: number;
  current: number;
  size: number;
  pages: number;
}

/** 消息列表（status=unread 只看未读） */
export const listMessages = (
  params: { current?: number; size?: number; status?: "unread" | "all" }
): Promise<ResponseChain<UserMessageListData> | null> =>
  reqResolve(
    request.get("/api/message/list", {
      params: { current: params.current, size: params.size, status: params.status === "unread" ? "unread" : undefined },
    })
  ).reqToast({ showSuccess: false, errorMsg: bridgeT('api.message.listFail', "获取消息列表失败") });

/** 未读数（铃铛角标）——WS 推送/页面切换驱动拉取，失败 toast 有重复弹出风险（C03-a 例外申报：现状已挂，保持不动） */
export const getMessageUnreadCount = (): Promise<ResponseChain<{ count: number }> | null> =>
  reqResolve(request.get("/api/message/unread-count")).reqToast({ showSuccess: false, errorMsg: bridgeT('api.message.unreadFail', "获取未读数失败") });

/** 标记已读（id 集合） */
export const markMessagesRead = (ids: string[]): Promise<ResponseChain<{ updated: number }> | null> =>
  reqResolve(request.post("/api/message/read", { ids })).reqToast({ showSuccess: false, errorMsg: bridgeT('api.message.readFail', "标记已读失败") });

/** 全部已读 */
export const markAllMessagesRead = (): Promise<ResponseChain<{ updated: number }> | null> =>
  reqResolve(request.post("/api/message/read-all")).reqToast({ showSuccess: false, errorMsg: bridgeT('api.message.readAllFail', "全部已读操作失败") });

/** 清空已读（硬删已读行） */
export const clearReadMessages = (): Promise<ResponseChain<{ removed: number }> | null> =>
  reqResolve(request.post("/api/message/clear-read")).reqToast({ showSuccess: false, errorMsg: bridgeT('api.message.clearReadFail', "清空已读消息失败") });

/** 任务执行日志行（0930 消息展开明细，回查 app_log 任务窗口） */
export interface TaskLogLine {
  id: string;
  level: string;
  message: string;
  createdAt: string;
}

export interface TaskLogData {
  lines: TaskLogLine[];
  /** 逐条行裸资源 id → 标题/平台（后端回填，查不到的 id 不在表内） */
  titles: Record<string, { title: string; platform: string }>;
}

/** 任务执行日志回查（jobId 来自消息记录，后端校验消息归属本人） */
export const fetchTaskLog = (jobId: string): Promise<ResponseChain<TaskLogData> | null> =>
  reqResolve(request.get(`/api/message/task-log/${jobId}`)).reqToast({ showSuccess: false, errorMsg: bridgeT('api.message.taskLogFail', "获取任务执行日志失败") });
