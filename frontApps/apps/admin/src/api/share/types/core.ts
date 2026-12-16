/**
 * Share 类型 · core：文件树 / TMDB 元数据 / ShareItem / 列表参数（全模块共享）
 * 2026-10-22 拆分自 index.ts，2026-10-27 再按域拆入 types/ 目录（类型定义逐字搬移）
 */

import type { TmdbMetaSource } from "@pkg/config";
import type { RequestPagination } from "@/api/request";

export interface FileTreeNode {
  name: string;
  type: "dir" | "file";
  size?: number;
  children?: FileTreeNode[];
  /** 平台文件 ID（夸克等；树刷新时写入，在线播放定位用） */
  fid?: string;
}

export interface FileTreeData {
  version: number;
  tree: FileTreeNode | null;
  fileCount: number | null;
  totalSize: number | null;
  probedAt: string;
  truncated: boolean;
}

export interface TmdbMeta {
  tmdbId: number;
  /** 元数据来源，缺省视为 tmdb（tmdbId 字段语义为外部平台 ID） */
  source?: TmdbMetaSource;
  mediaType: "movie" | "tv" | "game" | "book";
  title: string;
  originalTitle: string | null;
  releaseDate: string | null;
  year: number | null;
  posterPath: string | null;
  backdropPath: string | null;
  overview: string;
  voteAverage: number | null;
  genres: string[];
  notFound?: boolean;
  retrievedAt: string;
}

export interface ShareItem {
  id: string;
  userId: string;
  title: string;
  /** 2026-12-04 后端统一产出的展示标题（刮削名/保守清洗原文），缺失时回退 title */
  displayTitle?: string | null;
  url: string;
  platform: string;
  extractCode: string | null;
  status: number;
  viewCount: number;
  createdAt: string;
  updatedAt: string;
  /** 链接健康状态：0=未检测 / 1=有效 / 2=失效 / 3=检测异常 */
  linkStatus: number;
  /** 最后一次复检时间 */
  linkCheckedAt: string | null;
  /** 判定依据原文（仅管理端可见） */
  linkCheckReason: string | null;
  sourceType: "manual" | "crawl";
  taskId: string | null;
  searchQuery: string | null;
  source: string | null;
  fileTree: FileTreeData | null;
  /**
   * 0929 列表瘦列优化：管理/C 端列表不再返回 fileTree 全文（长尾 468KB 拖慢分页），
   * 以 hasTree 布尔投影替代（fileTree.tree 非空）；详情接口仍返回完整 fileTree
   */
  hasTree?: boolean;
  /** 软删时间（0929 管理列表可见软删行；null=未删） */
  deletedAt?: string | null;
  tmdbMeta: TmdbMeta | null;
  /** 海报路径（share_item 表列；版本行 spread 合并后在线播放入参取用；列表接口未投影时缺省） */
  posterPath?: string | null;
  /** 资源标签（列表/详情接口返回；详情带 typeName 供类型识别） */
  tags?: Array<{ id: string; name: string; typeId?: string; typeName?: string }>;
  /** 是否手动匹配 TMDB（手动绑定后为 true，自动匹配逻辑跳过） */
  manualMatch: boolean;
  /** 0922 T6.3：AI 审查状态（passed/unbound/suspicious/offline_illegal/failed/content_blocked/deleted_invalid/no_tree；null=未审查） */
  aiReviewStatus?: string | null;
  /** 0922 T6.3：AI 审查结论 JSON（分类/类型/置信度/rejectedWorks 审计条目） */
  aiReviewResult?: Record<string, unknown> | null;
  /** 详情接口附带：该资源的内容清单影片行（share_film_map × share_film，0922 起带 itemPaths） */
  worksFilms?: Array<{
    tmdbId: number;
    mediaType: string;
    seasonNumber: number;
    title: string;
    posterPath: string | null;
    overview: string | null;
    year: number | null;
    voteAverage: number | null;
    isPrimary: boolean;
    extraMeta: Record<string, unknown> | null;
    /** share_film_map.evidence.paths 原样（相对分享根的路径）；主绑定边为 [] */
    itemPaths: string[];
  }>;
  /** 详情接口附带：资源当前挂载的作品条目边（listShareItems 形态；手动匹配弹窗「当前匹配」数据源） */
  shareItems?: ShareItemEdge[];
}

/** 资源↔作品条目边（share_item + share_item_map 投影；evidence=null=主绑定镜像边） */
export interface ShareItemEdge {
  id: string;
  /** 归属作品不可变身份（2026-12-10），跳详情页用此 */
  workId: string;
  groupKey: string;
  title: string;
  originalTitle: string | null;
  kind: string;
  seasonNumber: number;
  externalSource: string;
  externalId: string | null;
  matchStatus: "pending" | "matched" | "verified" | "notFound";
  matchConfidence: number | null;
  year: number | null;
  releaseDate: string | null;
  posterPath: string | null;
  overview: string | null;
  voteAverage: number | null;
  genres: string[] | null;
  status: number;
  shareId: string;
  /** null=主绑定镜像边；manual=true=手动匹配附加边；paths 非空=AI 识别证据边 */
  evidence: { paths: string[]; sizeHint?: string; manual?: boolean } | null;
  contentConfidence: number | null;
  /** 主绑定条目（资源 tmdbMeta 指向；后端 adminDetail 标注，重绑到已有证据边时无镜像行、按条目键判定） */
  isPrimary?: boolean;
}

export interface ListParams extends Partial<RequestPagination> {
  keyword?: string;
  platform?: string;
  status?: number;
  linkStatus?: number;
  sourceType?: "all" | "manual" | "crawl";
  /** 标签 AND 筛选：资源需同时拥有全部给定标签 ID */
  tagIds?: string[];
  /** R5 TMDB 类型筛选（后端白名单校验） */
  genre?: string;
  /** 出品国家/地区筛选（ISO 3166-1 码，后端正则白名单） */
  country?: string;
  /** R5 年份区间 */
  yearFrom?: number;
  yearTo?: number;
  /** R5 排序：createdAt（默认）/ viewCount / rating */
  sort?: string;
}
