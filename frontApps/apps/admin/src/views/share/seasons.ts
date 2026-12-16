/**
 * 季覆盖文案工具（作品页版本卡 chip 与详情页「包含作品」区共用）
 *
 * works 语义（.docs/09-15/AI审查代码化与多作品展示需求.md）：
 * 一个资源可含同一作品的多季（works 逐季一项，coveredSeasons=[1,2,3,4,5]），
 * 也可含多部不同作品（多个 tmdbId）。
 */

/** 季覆盖压缩文案：[1,2,3,4,5]→「S01–S05」；[1,3]→「S01 S03」；空→空串 */
export function formatSeasonCoverage(seasons: number[] | null | undefined): string {
  const sorted = [...new Set(seasons ?? [])]
    .filter((n) => Number.isFinite(n) && (n as number) >= 1)
    .map((n) => Math.floor(n))
    .sort((a, b) => a - b);
  if (sorted.length === 0) return "";
  const label = (n: number) => `S${String(n).padStart(2, "0")}`;
  const runs: string[] = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (const n of sorted.slice(1)) {
    if (n === prev + 1) {
      prev = n;
      continue;
    }
    runs.push(start === prev ? label(start) : `${label(start)}–${label(prev)}`);
    start = n;
    prev = n;
  }
  runs.push(start === prev ? label(start) : `${label(start)}–${label(prev)}`);
  return runs.join(" ");
}

/** 剥标题尾部季标（「哥谭 第 1 季」→「哥谭」），作品聚合卡展示基础名 */
export function stripSeasonSuffix(title: string): string {
  return String(title || "")
    .replace(
      /\s*[（(【[]?\s*(?:第\s*[0-9一二三四五六七八九十百两]+\s*季|season\s*\d{1,2}|s\d{1,2})\s*[)）\]】]?\s*$/i,
      "",
    )
    .trim();
}
