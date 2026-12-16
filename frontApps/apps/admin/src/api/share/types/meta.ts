/**
 * Share 类型 · meta：多源刮削搜索 / 手动绑定 / 条目富化
 * （2026-10-27 自单文件 types.ts 按域拆分，类型定义逐字搬移）
 */

import type { SearchableMetaSource, TmdbMetaSource } from "@pkg/config";

export interface TmdbSearchItem {
  /** 外部平台 ID（TMDB id / Bangumi 条目 id） */
  externalId: number;
  source: TmdbMetaSource;
  mediaType: "movie" | "tv" | "game" | "book";
  title: string;
  originalTitle: string | null;
  releaseDate: string | null;
  year: number | null;
  posterPath: string | null;
  overview: string;
  voteAverage: number | null;
  genres: string[];
}

export interface TmdbSearchResult {
  results: TmdbSearchItem[];
  totalResults: number;
  totalPages: number;
}

export interface MetaSourceSearchOutcome {
  results: TmdbSearchItem[];
  totalResults: number;
  totalPages: number;
  ok: boolean;
  error: string | null;
}

export interface MetaSearchAllResult {
  sources: Record<SearchableMetaSource, MetaSourceSearchOutcome>;
}

export interface ManualBindItem {
  source?: SearchableMetaSource;
  externalId: number;
  mediaType: "movie" | "tv" | "game" | "book";
}

export interface TmdbCustomBindInput {
  title: string;
  /** 与后端 CustomMetaInput.metaType 对齐：custom 绑定支持全部 9 类内容形态（share_item.kind 全集） */
  mediaType:
    | "movie"
    | "tv"
    | "game"
    | "book"
    | "comic"
    | "software"
    | "course"
    | "music"
    | "other";
  originalTitle?: string | null;
  year?: number | null;
  posterPath?: string | null;
  overview?: string | null;
  voteAverage?: number | null;
  genres?: string[];
}

export interface ItemEnrichProgress {
  jobId: string;
  current: number;
  total: number;
  item?: { title?: string };
  enriched: number;
  notFound: number;
  skipped: number;
  failed: number;
}

export interface ItemEnrichFinished {
  total: number;
  enriched: number;
  notFound: number;
  skipped: number;
  failed: number;
}
