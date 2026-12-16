/**
 * Share 域常量单一来源（审查报告 前端 B2/B6 收敛）
 *
 * 消费方：@pkg/ui resource-card（卡片短标签+链接状态）、
 * apps/admin constants/share.ts（全量平台名）、views/share-public（链接状态）
 *
 * 2026-11-04 契约治理（C02）：LINK_STATUS 与平台键列表（SHARE_PLATFORMS）真源迁入
 * @zandian/contracts（shared/contracts，前后端 link: 共享），此处 re-export 维持既有
 * 导入路径零改动；PLATFORM_META 通过 satisfies 锁定键集必须与 SHARE_PLATFORMS 全等
 * （后端加/改平台而前端漏跟时，这里编译期报错，不再静默漂移）。展示文案（label/short/tagColor）
 * 仍以本表为前端文本真源。
 * 2026-11-18：META_SOURCES / SearchableMetaSource / TmdbMetaSource 亦下沉契约（原前端镜像
 * 后端 shareEnums.ts），此处 re-export 维持导入路径，来源 Tab 顺序跟随契约数组顺序。
 */
import type { SharePlatform } from '@zandian/contracts'

export { LINK_STATUS, META_SOURCES, SHARE_PLATFORMS } from '@zandian/contracts'
export type { LinkStatus, SearchableMetaSource, SharePlatform, TmdbMetaSource } from '@zandian/contracts'

/**
 * 平台元数据注册表（2026-10-27 收敛：六源合一后的前端文本真源，
 * 见 .docs/10-27/TG解析合并与平台注册表收敛方案.md）
 *
 * label=规范名（与后端 SHARE_PLATFORM_LABELS 文本一致，由 constants-enum-parity 机器校验——
 * 历史漂移实证：GOOGLE 曾为 GDrive、PAN_115 曾为 115网盘）；short=C 端资源卡短名（空间受限场景，
 * 有意短写勿「修正」）；tagColor=管理端 antd Tag 色名。
 *
 * 派生：PLATFORM_LABELS / PLATFORM_LABELS_CARD / admin PLATFORM_TAG_LABEL 均自本表派生；
 * icon（WorkCardItem/platformIcons）与 CSS 类（@pkg/ui PLATFORM_CLASSES）留在各自层同键挂靠，
 * 键集一致性由 satisfies Record<SharePlatform, PlatformMeta> 编译期锁定 + parity 哨兵校验。
 */
export interface PlatformMeta {
  label: string
  short: string
  tagColor: string
}

export const PLATFORM_META: Record<string, PlatformMeta> = {
  ALIYUN: { label: '阿里云盘', short: '阿里云盘', tagColor: 'geekblue' },
  QUARK: { label: '夸克网盘', short: '夸克', tagColor: 'orange' },
  BAIDU: { label: '百度网盘', short: '百度网盘', tagColor: 'volcano' },
  PAN_115: { label: '115 网盘', short: '115', tagColor: 'gold' },
  LANZOU: { label: '蓝奏云', short: '蓝奏云', tagColor: 'red' },
  PAN_123: { label: '123 网盘', short: '123 盘', tagColor: 'lime' },
  TIANYI: { label: '天翼云盘', short: '天翼', tagColor: 'cyan' },
  CMCC: { label: '移动云盘', short: '移动云', tagColor: 'blue' },
  MAGNET: { label: '磁力/电驴', short: '磁力', tagColor: 'magenta' },
  ONEDRIVE: { label: 'OneDrive', short: 'OneDrive', tagColor: 'blue' },
  GOOGLE: { label: 'Google Drive', short: 'GDrive', tagColor: 'cyan' },
  OTHER: { label: '其他', short: '其他', tagColor: 'default' }
} satisfies Record<SharePlatform, PlatformMeta>

/** 平台全量名称映射（后台管理/筛选用；自 PLATFORM_META 派生，勿手改——文本真源在 META） */
export const PLATFORM_LABELS: Record<string, string> = Object.fromEntries(
  Object.entries(PLATFORM_META).map(([k, m]) => [k, m.label])
)

/** 平台短名称映射（C 端资源卡空间受限用短写；自 PLATFORM_META 派生） */
export const PLATFORM_LABELS_CARD: Record<string, string> = Object.fromEntries(
  Object.entries(PLATFORM_META).map(([k, m]) => [k, m.short])
)

// META_SOURCES / SearchableMetaSource / TmdbMetaSource 真源自 2026-11-18 迁入 @zandian/contracts，
// 已在文件头部 re-export，前端导入路径不变。来源 Tab 顺序即契约数组顺序：
// tmdb 影视 → 动漫两源 → 游戏 → 书籍两源 → 国产影视。
