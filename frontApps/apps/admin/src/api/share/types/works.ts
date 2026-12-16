/**
 * Share 类型 · works：作品管理（share_work 一行一部作品，后台管理）
 *
 * 与 items（share_item 条目）区分：作品是稳定身份实体，一行 = 一部作品，
 * 可挂多个条目。时间字段有两套语义，勿混用：
 * - createdAt/updatedAt：作品实体自身时间（后台编辑落点）
 * - latestItemCreatedAt：组内成员条目最新收录（与 C 端「最新收录」同口径）
 */

export interface ShareWorkAdminRow {
  id: string;
  /** 作品标题（后台编辑后 C 端卡片优先展示） */
  title: string;
  /** 内容类型：movie/tv/game/book/comic/software/course/music/other */
  kind: string;
  /** 当前主 workKey（只读，重匹配时由系统维护） */
  canonicalKey: string;
  /** 0 = 显示 / 1 = 隐藏（隐藏后 C 端卡片与详情页均不可见） */
  status: number;
  /** 成员条目数 */
  itemCount: number;
  /** 组内成员条目最新收录时间（C 端排序键同口径）；无条目为 null */
  latestItemCreatedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ShareWorkAdminItemBrief {
  id: string;
  title: string;
  kind: string;
  status: number;
  createdAt: string;
}

export interface ShareWorkAdminDetail extends ShareWorkAdminRow {
  items: ShareWorkAdminItemBrief[];
}

import type { RequestPagination } from "@/api/request";

export interface ShareWorkAdminListParams extends Partial<RequestPagination> {
  keyword?: string;
  kind?: string;
  status?: number;
  /** 排序字段白名单（见后端 WORK_SORT_FIELDS） */
  sortField?: string;
  sortOrder?: 'asc' | 'desc';
}

export interface ShareWorkAdminListData {
  records: ShareWorkAdminRow[];
  total: number;
  current: number;
  size: number;
}

/** 作品编辑入参（选填，仅传需要修改的；canonicalKey 不可编辑） */
export interface ShareWorkAdminUpdateInput {
  title?: string;
  kind?: string;
  status?: number;
}
