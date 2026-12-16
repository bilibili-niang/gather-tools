/**
 * Share 类型 · jobs：批量任务（Excel 导入 / 链接检测 / 文件树刷新 / TMDB 富化）
 * （2026-10-27 自单文件 types.ts 按域拆分，类型定义逐字搬移）
 */

export interface ExcelImportPreviewData {
  sheetCount: number;
  totalRows: number;
  parsed: number;
  skipped: {
    placeholder: number;
    empty: number;
    invalidUrl: number;
    fileDup: number;
    dbExists: number;
  };
  byPlatform: Record<string, number>;
  bySheet: Record<string, number>;
  byStatus: Record<string, number>;
  samples: Array<{
    sheet: string;
    row: number;
    title: string;
    url: string;
    platform: string;
    status: number;
    linkStatus: number;
  }>;
}

export interface ExcelImportJobStart {
  jobId: string;
  total: number;
  reused: boolean;
}

export interface ExcelImportProgress {
  jobId: string;
  current: number;
  total: number;
  title?: string;
  inserted: number;
  duplicated: number;
  errors: number;
}

export interface ExcelImportFinished {
  total: number;
  inserted: number;
  duplicated: number;
  errors: number;
  byPlatform: Record<string, number>;
}

export interface LinkCheckResult {
  id: string;
  title: string;
  platform: string;
  url: string;
  linkStatus: number;
  reason: string | null;
  shareTitle: string | null;
  elapsedMs: number;
}

export interface LinkCheckSummary {
  total: number;
  valid: number;
  invalid: number;
  error: number;
  items: LinkCheckResult[];
}

export interface LinkCheckProgress {
  jobId: string;
  current: number;
  total: number;
  item: LinkCheckResult;
  summary: { valid: number; invalid: number; error: number };
}

export interface LinkCheckJobStart {
  /** 空 jobId = 没有待检测条目 */
  jobId: string;
  total: number;
  /** true = 已有任务在跑，复用了该 jobId */
  reused: boolean;
}

export type LinkCheckScope = "pending" | "all";

export interface LinkCheckParams {
  /** 精确指定资源 ID 列表（优先于 scope） */
  ids?: string[];
  /** 检测范围：pending=未检测+异常重试（默认），all=全量复检 */
  scope?: LinkCheckScope;
  /** 单次上限 1-50，默认 20 */
  limit?: number;
}

export interface FileTreeRefreshResult {
  id: string;
  title: string;
  platform: string;
  /** true = 本次探测到树并已写入 */
  updated: boolean;
  /** 树是否被预算/上限截断 */
  truncated: boolean;
  /** 平台直出的文件+目录总数 */
  fileCount: number | null;
  /** 未探测到树的原因（失效/需提取码/探测异常等） */
  reason: string;
}

export interface FileTreeRefreshSummary {
  total: number;
  updated: number;
  unchanged: number;
  failed: number;
  items: FileTreeRefreshResult[];
}

export interface FileTreeRefreshProgress {
  jobId: string;
  current: number;
  total: number;
  item: FileTreeRefreshResult;
  summary: { updated: number; unchanged: number; failed: number };
}

export interface TmdbEnrichProgress {
  jobId: string;
  current: number;
  total: number;
  id: string;
  title: string;
  /** matched=采信新标题 / kept=保留原标题 / notFound=TMDB 未找到 / failed=异常 / skipped=手动匹配跳过 */
  outcome: "matched" | "kept" | "notFound" | "failed" | "skipped";
  /** matched 时的最终标题 */
  finalTitle?: string | null;
  summary: { enriched: number; notFound: number; failed: number };
}

export interface TmdbEnrichSummary {
  total: number;
  enriched: number;
  notFound: number;
  failed: number;
}

/** 批量重匹配单条进度（P3，WS share:tmdb-enrich:{jobId}:progress，复用 enrich topic 按 jobId 隔离） */
export interface TmdbRematchProgress {
  jobId: string;
  current: number;
  total: number;
  id: string;
  title: string;
  /** matched=重绑成功 / skipped=手动锁定跳过 / notFound=TMDB 未找到 / failed=异常 */
  outcome: "matched" | "skipped" | "notFound" | "failed";
  /** 本条 LLM 识别出的搜索词 */
  query?: string | null;
  summary: { matched: number; skipped: number; notFound: number; failed: number };
}

export interface TmdbRematchSummary {
  total: number;
  matched: number;
  skipped: number;
  notFound: number;
  failed: number;
}
