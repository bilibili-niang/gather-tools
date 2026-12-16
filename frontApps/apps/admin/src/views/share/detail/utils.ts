import { formatFileSize } from "@pkg/utils";
import { formatDate, type FileTreeNode } from "@pkg/core";

export interface LinkFreshness {
  label: "最近检测" | "检测较早" | "建议复检" | "尚未检测";
  level: "recent" | "aging" | "stale" | "unknown";
}

export function getLinkFreshness(
  value: string | null | undefined,
  now = new Date(),
): LinkFreshness {
  if (!value) return { label: "尚未检测", level: "unknown" };

  const checkedAt = new Date(value);
  if (Number.isNaN(checkedAt.getTime()))
    return { label: "尚未检测", level: "unknown" };

  const elapsedDays = Math.max(
    0,
    Math.floor((now.getTime() - checkedAt.getTime()) / 86400000),
  );
  if (elapsedDays <= 7) return { label: "最近检测", level: "recent" };
  if (elapsedDays <= 30) return { label: "检测较早", level: "aging" };
  return { label: "建议复检", level: "stale" };
}

export interface TreeStats {
  directoryCount: number;
  fileCount: number;
}

export function getTreeStats(node: FileTreeNode | null | undefined): TreeStats {
  if (!node) return { directoryCount: 0, fileCount: 0 };

  return (node.children || []).reduce(
    (stats, child) => {
      const childStats = getTreeStats(child);
      return {
        directoryCount: stats.directoryCount + childStats.directoryCount,
        fileCount: stats.fileCount + childStats.fileCount,
      };
    },
    {
      directoryCount: node.type === "dir" ? 1 : 0,
      fileCount: node.type === "file" ? 1 : 0,
    },
  );
}

export function formatBytes(value: number | null | undefined) {
  if (!value || value < 0) return "大小未知";

  return formatFileSize(value);
}

export function formatDateTime(value: string | null | undefined) {
  if (!value) return "暂无记录";

  // 统一走 @pkg/core formatDate：北京时间、YYYY-MM-DD HH:mm:ss（原 toLocaleString 为浏览器时区 + 斜杠格式）
  return formatDate(value) || "暂无记录";
}

// ========== 资源类型识别（详情页类型视觉区分用） ==========

/** 可做视觉区分的资源类型；null 表示无明确类型（页面保持中性主色） */
export type ResourceKind =
  | "game"
  | "film"
  | "tv"
  | "anime"
  | "book"
  | "course"
  | "software";

export interface ResourceKindInfo {
  kind: ResourceKind | null;
  /** 命中的「资源分类」标签（徽章展示后从标签 chips 里剔除，避免重复） */
  tag: { id: string; name: string } | null;
}

/** 「资源分类」类型下的标签名 → 资源类型（新增类型时在此登记即可获得专属配色） */
const KIND_TAG_NAMES: Record<string, ResourceKind> = {
  游戏: "game",
  影片: "film",
  电影: "film",
  剧集: "tv",
  电视剧: "tv",
  动漫: "anime",
  动画: "anime",
  电子书: "book",
  小说: "book",
  漫画: "book",
  网课: "course",
  课程: "course",
  教程: "course",
  软件: "software",
  工具: "software",
};

/** 无类型标签时按刮削元数据兜底 */
const MEDIA_TYPE_KIND: Record<string, ResourceKind> = {
  game: "game",
  movie: "film",
  tv: "tv",
};

/** 资源类型判定：资源分类标签优先（人工标注意图）→ 刮削 mediaType 兜底 */
export function resolveResourceKind(share: {
  tags?: Array<{ id: string; name: string; typeName?: string }>;
  tmdbMeta?: { mediaType?: string } | null;
}): ResourceKindInfo {
  for (const tag of share.tags ?? []) {
    if (tag.typeName && tag.typeName !== "资源分类") continue;
    const kind = KIND_TAG_NAMES[tag.name];
    if (kind) return { kind, tag: { id: tag.id, name: tag.name } };
  }
  const mediaKind = share.tmdbMeta?.mediaType
    ? MEDIA_TYPE_KIND[share.tmdbMeta.mediaType]
    : undefined;
  return { kind: mediaKind ?? null, tag: null };
}

/** 影片信息卡的类型 Tag（游戏/电影/剧集）是否与页面类型徽章语义重复 */
export function mediaTypeMatchesKind(
  kind: ResourceKind | null,
  mediaType?: string,
): boolean {
  if (!kind || !mediaType) return false;
  return MEDIA_TYPE_KIND[mediaType] === kind;
}

// ========== 部号/集号解析（详情页内容清单徽章用） ==========

const CN_DIGIT: Record<string, number> = {
  一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
};

/** 中文数字（一~九十九）或阿拉伯数字 → 数值；解析失败返回 null（与后端 CodeReview/works.ts parseCnNumber 同规则） */
function cnToNum(s: string): number | null {
  const t = s.trim();
  if (/^\d{1,3}$/.test(t)) return Number(t);
  if (t === "十") return 10;
  const m10 = t.match(/^([一二三四五六七八九])?十([一二三四五六七八九]?)$/);
  if (m10) return (m10[1] ? CN_DIGIT[m10[1]] : 1) * 10 + (m10[2] ? CN_DIGIT[m10[2]] : 0);
  if (CN_DIGIT[t] != null) return CN_DIGIT[t];
  return null;
}

/**
 * 从文件夹/文件名称解析部号/集号徽章；解析不出返回 null（不猜）。
 * 规则优先级：第N部 > 第N季 > Sxx > 第N集/EPxx > 零填充数字开头（01.mp4 → 第1集）。
 * 零填充限定防误伤年份/分辨率开头文件名（2004.x / 1080p.x 不匹配）。
 */
export function parsePartLabel(name: string): string | null {
  const mPart = name.match(/第\s*([0-9一二三四五六七八九十两]+)\s*部/i);
  if (mPart) {
    const n = cnToNum(mPart[1]);
    if (n != null) return `第${n}部`;
  }
  const mSeason = name.match(/第\s*([0-9一二三四五六七八九十两]+)\s*季/i);
  if (mSeason) {
    const n = cnToNum(mSeason[1]);
    if (n != null) return `第${n}季`;
  }
  const mS = name.match(/(?:^|[^a-z0-9])s(\d{1,2})(?:e\d{1,3})?(?![a-z0-9])/i);
  if (mS) return `S${Number(mS[1])}`;
  const mEp = name.match(/第\s*([0-9一二三四五六七八九十两]+)\s*[集话話]/i);
  if (mEp) {
    const n = cnToNum(mEp[1]);
    if (n != null) return `第${n}集`;
  }
  const mEpLead = name.match(/^(?:ep|e)0*(\d{1,3})(?:[.\s_-]|$)/i);
  if (mEpLead) return `第${Number(mEpLead[1])}集`;
  const mLead = name.match(/^0+(\d{1,2})(?:[.\s_-]|$)/);
  if (mLead) return `第${Number(mLead[1])}集`;
  return null;
}

/** 徽章中的数字（第10部 → 10 / S2 → 2）；无徽章 null */
function partNumber(label: string | null): number | null {
  if (!label) return null;
  const m = label.match(/\d+/);
  return m ? Number(m[0]) : null;
}

/** 内容清单排序：有号按号（部/季/集数字混排时按数值），无号按原名 */
export function comparePartItems(
  a: { name: string; partLabel: string | null },
  b: { name: string; partLabel: string | null },
): number {
  const na = partNumber(a.partLabel);
  const nb = partNumber(b.partLabel);
  if (na != null && nb != null) return na - nb;
  if (na != null) return -1;
  if (nb != null) return 1;
  return a.name.localeCompare(b.name, "zh-CN");
}
