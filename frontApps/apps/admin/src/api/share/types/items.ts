/**
 * Share 类型 · items：条目管理（行 / 详情 / 成员资源边 / 列表参数与结果 / 更新输入）
 * （2026-10-27 自单文件 types.ts 按域拆分）
 *
 * ⚠️ 类型层变更（超出纯搬移）：原文件 L789 存在第二处同名异形 ShareItemEdge
 * （条目管理成员资源边，evidence.sizeHint 为 number，与 core 形态字段集不同），
 * 与 core ShareItemEdge 发生 interface 合并冲突（vue-tsc TS2717）。
 * 现更名 ItemManageShareEdge，ShareItemAdminDetail.edges 同步引用新名。
 */

import type { RequestPagination } from "@/api/request";

export interface ShareItemAdminRow {
  id: string;
  /** 条目键：e:<source>:<externalId> / t:<title>:<kind>（含季段） */
  groupKey: string;
  title: string;
  /** 内容类型：movie/tv/game/book/comic/software/course/music/other */
  kind: string;
  /** 季号（0 = 非剧集/整部） */
  seasonNumber: number;
  /** 外部来源（tmdb/anilist/...；null = 标题键条目） */
  externalSource: string | null;
  externalId: string | null;
  /** 匹配状态：pending/matched/verified/notFound */
  matchStatus: string;
  matchConfidence: number | null;
  year: number | null;
  posterPath: string | null;
  overview: string | null;
  genres: string[];
  /** 0 = 显示 / 1 = 隐藏（C 端不可见） */
  status: number;
  /** 成员资源数（关联边数） */
  versionCount: number;
  createdAt: string;
  updatedAt: string;
}

/** 条目管理的成员资源边（原与 core ShareItemEdge 同名异形，2026-10-27 更名消除 TS2717） */
export interface ItemManageShareEdge {
  shareId: string;
  shareTitle: string;
  platform: string;
  /** 链接状态（0=未检测/1=有效/2=失效/3=异常，同 LINK_STATUS） */
  linkStatus: number;
  /** 资源自身状态（0=上架/1=下架/2=软删，同 SHARE_STATUS） */
  shareStatus: number;
  /** 证据（分享内命中的文件路径等） */
  evidence: { paths: string[]; sizeHint?: number } | null;
  /** 边状态：0 = 正常 / 1 = 停用 */
  edgeStatus: number;
}

export interface ShareItemAdminDetail extends ShareItemAdminRow {
  edges: ItemManageShareEdge[];
}

export interface ShareItemAdminListParams extends Partial<RequestPagination> {
  keyword?: string;
  kind?: string;
  matchStatus?: string;
  status?: number;
  externalSource?: string;
}

export interface ShareItemAdminListData {
  records: ShareItemAdminRow[];
  total: number;
  current: number;
  size: number;
  pages: number;
}

export interface ShareItemAdminUpdateInput {
  title?: string;
  kind?: string;
  seasonNumber?: number;
  externalSource?: string | null;
  externalId?: string | null;
  year?: number | null;
  posterPath?: string | null;
  overview?: string | null;
  genres?: string[];
}
