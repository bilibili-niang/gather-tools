/**
 * Share 业务域契约（前后端单一真源）
 *
 * 迁移自：backend/apps/crossPlatformBackend/src/config/shareEnums.ts 与
 *        frontApps/apps/admin/src/constants/share.ts、frontApps/packages/config/src/share.ts
 * 的三处人工同步字面值（2026-11-04 契约治理批次 C02，方案：.docs/11-04/前后端契约治理与薄弱点修复方案.md §2.2）
 *
 * 纪律：本包只放纯数据（as const 字面值 + typeof 派生类型），展示用 LABELS/META/TAG 留各端派生。
 * 修改任何字面值 = 前后端契约变更，需两端同步评估（re-export 链路会自动跟随，不再有静默漂移）。
 */

/** 分享运营状态（share.status） */
export const SHARE_STATUS = {
  ONLINE: 0,    // 上架
  OFFLINE: 1,   // 已下架
  DELETED: 2    // 已删除
} as const

export type ShareStatus = (typeof SHARE_STATUS)[keyof typeof SHARE_STATUS]

/** 分享来源类型（share.sourceType） */
export const SHARE_SOURCE_TYPE = {
  MANUAL: 'manual',
  CRAWL: 'crawl',
  IMPORT: 'import' // 批量外部导入（如 excel 备份收录），语义等同 crawl 的「内容资源」，区别于 manual 测试行
} as const

export type ShareSourceType = (typeof SHARE_SOURCE_TYPE)[keyof typeof SHARE_SOURCE_TYPE]

/**
 * 链接健康状态（share.linkStatus）
 * 与运营状态 status 正交：status 是运营决策（人工上下架/举报下架），
 * linkStatus 是对网盘分享链接的客观探测结果，由链接检测接口手动触发写入。
 */
export const LINK_STATUS = {
  UNCHECKED: 0, // 未检测
  VALID: 1,     // 有效（能拿到分享标题/stoken/提取码页）
  INVALID: 2,   // 失效（命中失效文案 / HTTP 404）
  ERROR: 3      // 检测异常（网络不通/触发风控，不代表资源失效）
} as const

export type LinkStatus = (typeof LINK_STATUS)[keyof typeof LINK_STATUS]

/** 投诉类型（share_report.reportType） */
export const REPORT_TYPE = {
  INFRINGEMENT: 'infringement' // 侵权
} as const

export type ReportType = (typeof REPORT_TYPE)[keyof typeof REPORT_TYPE]

/** 投诉处理状态（share_report.status） */
export const REPORT_STATUS = {
  PENDING: 0,   // 待处理
  HANDLED: 1,   // 已处理
  IGNORED: 2    // 已忽略
} as const

export type ReportStatus = (typeof REPORT_STATUS)[keyof typeof REPORT_STATUS]

/**
 * 网盘平台键列表（2026-11-04 迁入：键列表为前后端契约，展示文案 LABELS/META 留各端）
 * 平台识别正则与探测能力白名单（TREE_CAPABLE_PLATFORMS）等后端专属派生留在后端 shareEnums.ts
 */
export const SHARE_PLATFORMS = [
  'ALIYUN',    // 阿里云盘
  'QUARK',     // 夸克网盘
  'BAIDU',     // 百度网盘
  'PAN_115',   // 115 网盘
  'LANZOU',    // 蓝奏云
  'PAN_123',   // 123 网盘
  'TIANYI',    // 天翼云盘（电信 cloud.189.cn / 21cn）
  'CMCC',      // 移动云盘（中国移动 caiyun/yun.139.com，原和彩云）
  'MAGNET',    // 磁力/电驴（magnet:? / ed2k://，无文件树，靠发布名识别）
  'ONEDRIVE',  // OneDrive
  'GOOGLE',    // Google Drive
  'OTHER'      // 兜底
] as const

export type SharePlatform = (typeof SHARE_PLATFORMS)[number]

/**
 * 影视/条目元数据来源清单（2026-11-18 下沉：此前后端 shareEnums.ts 与前端 @pkg/config 各持一份，
 * 靠 constants-enum-parity.test.ts 守双端一致；下沉后为编译期单一真源）。
 * 新增来源 = 本数组加一项 → 两端 re-export 自动跟随；后端 MetaProvider 注册表由 TS 完整性检查强制补齐。
 * 数组顺序即前端来源 Tab 展示顺序，勿随意重排。
 */
export const META_SOURCES = ['tmdb', 'anilist', 'bangumi', 'game', 'googlebooks', 'douban', 'youku', 'hongguo'] as const

/** 可搜索来源（每个值须对应后端 MetaProvider providers 注册表里的一个 Provider） */
export type SearchableMetaSource = (typeof META_SOURCES)[number]

/** 元数据来源全集（+custom=管理员自定义填写，不参与搜索；历史数据缺省视为 tmdb） */
export type TmdbMetaSource = SearchableMetaSource | 'custom'
