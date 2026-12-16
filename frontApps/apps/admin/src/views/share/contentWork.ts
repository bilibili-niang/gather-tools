/**
 * shareItems/worksFilms 行 → ContentWork 展示模型共享 mapper（2026-11-03 抽取）
 *
 * work 作品页（loadSelected / refreshSelected）与 detail 详情页三处逐字重复的字段映射
 * 收敛于此，新增展示字段只需改本文件；映射语义与原三处一致：
 * itemPaths 取 evidence.paths（worksFilms 兜底行无 evidence，落 []）。
 * 入参为鸭子类型（shareItems 边行 ShareItemEdge 与 worksFilms 行的共同形状子集），
 * 两种行均可直接传入，无需断言。
 */
import type { ContentWork } from "./components/ContentList";

/** ContentWork 映射所需行字段（ShareItemEdge / worksFilms 行共同形状） */
interface ContentWorkSource {
  title: string;
  posterPath: string | null;
  overview?: string | null;
  year?: number | null;
  voteAverage?: number | null;
  seasonNumber?: number | null;
  evidence?: { paths: string[] } | null;
}

export function toContentWork(it: ContentWorkSource): ContentWork {
  return {
    title: it.title,
    posterPath: it.posterPath,
    overview: it.overview,
    year: it.year,
    voteAverage: it.voteAverage,
    seasonNumber: it.seasonNumber,
    itemPaths: it.evidence?.paths ?? [],
  };
}
