/**
 * Share 类型 · public：C 端公共（统计/落地页/作品卡/版本/排行/标签/审查/夸克转存）
 * （2026-10-27 自单文件 types.ts 按域拆分，类型定义逐字搬移）
 */

import type { RequestPagination } from "@/api/request";

export interface ShareStats {
  /** 上架资源总数 */
  totalShares: number;
  /** 覆盖网盘平台数 */
  platformCount: number;
  /** 已匹配影视条目数 */
  movieCount: number;
}

export interface SharePlatformOption {
  /** 平台标识（QUARK/BAIDU/...），展示名用 @pkg/config 的 PLATFORM_LABELS 映射 */
  platform: string;
  /** 该平台的上架资源数 */
  count: number;
}

export interface ShareLandingSummary {
  stats: {
    /** 上架资源总数 */
    totalShares: number;
    /** 已匹配影视条目数 */
    movieCount: number;
  };
  /** 库内实际有资源的平台（公开口径，按资源量降序） */
  platforms: SharePlatformOption[];
}

export interface ShareSuggestItem {
  id: string;
  title: string;
  /** 统一展示名（后端已处理 mismatch/占位 meta 降级）：短剧优先用它，title 保留原文 */
  displayTitle?: string | null;
  platform: string;
  linkStatus: number;
  year: number | null;
  posterPath: string | null;
}

export interface WorkCard {
  id: string;
  title: string;
  platform: string;
  hasExtractCode: boolean;
  linkStatus: number;
  viewCount: number;
  createdAt: string;
  tmdbId: number | null;
  year: number | null;
  posterPath: string | null;
  rating: number | null;
  fileCount: number | null;
  /** 0922 T2.2：全组版本体积之和（bytes；无树资源为 null）——卡片常显资源大小 */
  totalSize: number | null;
  versionCount: number;
  /** 全组资源对该作品的季覆盖（多季合集：[1,2,3,4,5]；空=整部/非剧集） */
  coveredSeasons: number[];
}

export interface WorkListParams extends Partial<RequestPagination> {
  keyword?: string;
  /** createdAt（默认最新）/ viewCount（最热）/ rating（评分）/ random（随机，落地页随机作品区） */
  sort?: string;
  /** 只返回已正确匹配外部源的作品（externalSource 非 none 且 externalId 非空）；落地页随机区用，缺省不过滤 */
  matchedOnly?: boolean;
  platform?: string;
  /** TMDB 类型（后端白名单校验） */
  genre?: string;
  /** 出品国家/地区（ISO 3166-1 码） */
  country?: string;
  yearFrom?: number;
  yearTo?: number;
  /** 标签 AND 筛选（资源需同时拥有全部标签，axios 数组自动逗号化） */
  tagIds?: string[];
}

export interface WorkVersion {
  id: string;
  title: string;
  platform: string;
  posterPath: string | null;
  hasExtractCode: boolean;
  linkStatus: number;
  linkCheckedAt: string | null;
  viewCount: number;
  fileCount: number | null;
  createdAt: string;
  /** 该资源覆盖此作品的季（多季合集：[1,2,3,4,5]；空=整部/电影/未识别季） */
  coveredSeasons: number[];
}

/** 演职员-演员（TMDB cast 子集，2026-12-10 作品详情页） */
export interface WorkCreditCast {
  /** TMDB person id */
  id: number;
  name: string;
  /** 角色名（可能为空串） */
  character: string;
  /** 头像相对路径（经 tmdbImageUrl 拼接） */
  profilePath: string | null;
  /** TMDB 原始排序（主演在前） */
  order: number;
}

/** 演职员-职员（只含导演/编剧/制片/摄影/配乐等关键岗位） */
export interface WorkCreditCrew {
  id: number;
  name: string;
  /** 岗位：Director / Writer / Screenplay / Producer … */
  job: string;
  /** 部门：Directing / Writing / Production … */
  department: string;
  profilePath: string | null;
}

export interface WorkCredits {
  cast: WorkCreditCast[];
  crew: WorkCreditCrew[];
}

/** 作品副信息（分类/地区/上映/合集/演职员/片长/语言）：条目口径与影片行口径共有 */
export interface WorkSideMeta {
  /** 已归一的展示分类（TMDB 标准中文名，无则空数组） */
  genres: string[];
  /** 非标准标签（bangumi 标签等，次要展示） */
  genreTags: string[];
  /** 出品国家/地区 ISO 码（US/CN/HK…） */
  originCountries: string[];
  releaseDate: string | null;
  collectionName: string | null;
  credits: WorkCredits | null;
  /** 片长分钟（tv 为单集时长） */
  runtime: number | null;
  spokenLanguages: string[] | null;
}

export interface WorkVersions extends Partial<WorkSideMeta> {
  tmdbId: number;
  tmdbTitle: string | null;
  year: number | null;
  posterPath: string | null;
  /** TMDB 评分（0-10，works 富化项兜底来源；无评分 null） */
  rating: number | null;
  versions: WorkVersion[];
}

export interface ShareItemCard {
  /** 代表条目 id（32 位十六进制） */
  id: string;
  /** 作品不可变身份（share_work.id，32hex）：跳详情页用此，替代派生的 groupKey（2026-12-10） */
  workId: string;
  /** 代表资源 share.id（32 位十六进制）：重匹配未跑 AI 时的写回兜底，勿与条目 id 混用 */
  shareId: string;
  /** 影片键：e:<source>:<externalId> / t:<title>:<kind>（已去季）。仅供展示/兼容，不再用于跳 URL */
  groupKey: string;
  title: string;
  /** 统一展示名（2026-12-09）：真 tmdb 正式名 > 保守清洗原始标题；短剧不再裸显脏标题。回退 title */
  displayTitle?: string | null;
  kind: string;
  seasonNumber: number;
  externalSource: string | null;
  externalId: string | null;
  platform: string;
  /** 成员资源平台去重列表（作品卡 hover 平台 icon 组数据源） */
  platforms: string[];
  hasExtractCode: boolean;
  linkStatus: number;
  viewCount: number;
  createdAt: string;
  year: number | null;
  posterPath: string | null;
  rating: number | null;
  fileCount: number | null;
  totalSize: number | null;
  versionCount: number;
}

export interface ItemVersion extends Omit<WorkVersion, "coveredSeasons"> {
  coveredSeasons?: number[];
  url?: string;
  extractCode?: string | null;
}

export interface ItemVersions {
  /** 作品不可变身份（32hex）：URL 与 canonical 用此 */
  workId: string;
  /** 归一后的作品分类（TMDB 标准中文名，如剧情/奇幻/动作）：相关资源按类别推荐用 */
  genres?: string[] | null;
  /** 非标准标签（bangumi 标签等） */
  genreTags?: string[] | null;
  /** 规范 URL：/share/work/{workId} */
  canonicalUrl: string;
  /** 代表条目当前 groupKey（可变，仅展示/兼容，不用于 URL） */
  groupKey: string;
  title: string | null;
  kind: string;
  seasonNumber: number;
  externalSource: string | null;
  externalId: string | null;
  year: number | null;
  posterPath: string | null;
  rating: number | null;
  overview: string | null;
  /** 演职员副信息（作品详情接口可能携带；条目口径，与 WorkSideMeta.credits 同形） */
  credits?: WorkCredits | null;
  versions: ItemVersion[];
}

export interface ItemVersionAdmin extends ItemVersion {
  status: number;
}

export interface ItemVersionsAdmin extends Omit<ItemVersions, "versions"> {
  versions: ItemVersionAdmin[];
}

export interface ShareRankItem {
  rank: number;
  id: string;
  /** 作品不可变身份（share_work.id）；前端优先跳作品详情，缺省时回退资源详情 */
  workId?: string;
  title: string;
  /** 统一展示名（后端已处理 mismatch/占位 meta 降级）：短剧优先用它，title 保留原文 */
  displayTitle?: string | null;
  platform: string;
  viewCount: number;
  createdAt: string;
  year: number | null;
  posterPath: string | null;
  rating: number | null;
}

export interface ShareTagItem {
  id: string;
  typeId: string;
  typeName?: string;
  name: string;
  sort: number;
  /** 初始词表内置标签，不可删除 */
  isBuiltin: boolean;
  /** 引用该标签的未删除资源数 */
  shareCount: number;
}

export interface ShareTagTypeItem {
  id: string;
  name: string;
  sort: number;
  isBuiltin: boolean;
  tags: ShareTagItem[];
}

export type ShareReviewDimension = "invalid" | "invalidNoTree" | "noTree" | "recycled";

export interface ShareReviewSummary {
  invalid: number;
  invalidNoTree: number;
  noTree: number;
  recycled: number;
}

export interface ShareReviewRow {
  id: string;
  title: string;
  platform: string;
  status: number;
  linkStatus: number;
  linkCheckedAt: string | null;
  linkCheckReason: string | null;
  sourceType: string;
  extractCode: string | null;
  createdAt: string;
  deletedAt: string | null;
}

export interface QuarkFolderItem {
  fid: string;
  name: string;
}

export interface QuarkSaveItemResult {
  /** 分享文件树节点 fid */
  fid: string;
  name: string;
  ok: boolean;
  savedFid?: string;
  message?: string;
}
