import type { StatusTagConfig } from './types'
// 前后端共享契约真源（shared/contracts，2026-11-04 C02 迁移）：枚举字面值/WS 前缀不再手写
import { LINK_STATUS, SHARE_STATUS, WS_EVENT, buildEventKey } from '@zandian/contracts'
import type { WsTaskEventPhase } from '@zandian/contracts'

/**
 * 分享域弹窗宽度常量（useModal width 引用，避免字面量散落各处）
 */
export const SHARE_MODAL_WIDTH = {
  /** 资源详情（海报 + 信息 + 资源树） */
  DETAIL: 920,
  /** 手动匹配影视信息（左树右操作两栏；宽度由 CSS 变量 --share-modal-matching-width 约束） */
  TMDB_MANUAL_MATCH: 'var(--share-modal-matching-width)',
  /** 作品卡右键重新匹配（单列三步表单 + 候选网格；与手动匹配同宽，同受 CSS 变量约束） */
  WORK_REMATCH: 'var(--share-modal-matching-width)',
  /** 批量重匹配逐条确认（队列进度 + 候选网格 + 翻页操作，比单条更宽） */
  BATCH_REVIEW: 'min(920px, 94vw)',
  /** 下架等单一确认类小弹窗 */
  CONFIRM: 420,
  /** 条目编辑（两列表单网格） */
  ITEM_EDIT: 680,
  /** 条目成员资源（边列表表格） */
  ITEM_EDGES: 860
} as const

/** 元数据来源标签（与后端 TmdbMetaSource 值一一对应；审查报告前端 B1 单一来源） */
export const TMDB_SOURCE_LABEL: Record<string, string> = {
  tmdb: 'TMDB',
  anilist: 'AniList',
  bangumi: 'Bangumi',
  game: 'RAWG',
  googlebooks: 'Google Books',
  douban: '豆瓣',
  youku: '优酷',
  hongguo: '红果',
  custom: '自定义',
}

/** 来源收录内容说明（手动匹配弹窗来源 Tab 副文案；键域 = META_SOURCES，2026-10-09 抽离——
 *  此前硬编码在 TmdbManualMatchModal 的 SOURCE_OPTIONS 里，与来源清单双处维护） */
import { META_SOURCES, type SearchableMetaSource } from '@pkg/config'
export const META_SOURCE_DESC: Record<SearchableMetaSource, string> = {
  tmdb: '影视',
  anilist: '动漫',
  bangumi: '动漫游戏',
  game: '游戏',
  googlebooks: '书籍',
  douban: '中文书籍',
  youku: '国产影视综艺',
  hongguo: '红果短剧',
}

/** 可搜索来源选项（手动匹配弹窗 Tab；顺序/取值域跟随 @pkg/config META_SOURCES 真源派生） */
export const META_SOURCE_OPTIONS: { value: SearchableMetaSource; label: string }[] = META_SOURCES.map(value => ({
  value,
  label: `${TMDB_SOURCE_LABEL[value]} · ${META_SOURCE_DESC[value]}`,
}))

// SHARE_STATUS / SHARE_SOURCE_TYPE / LINK_STATUS 真源在 @zandian/contracts（前后端共享契约包），
// re-export 维持既有导入路径零改动；展示用 TAG/LABEL 映射留在下方各端派生
export { LINK_STATUS, SHARE_SOURCE_TYPE, SHARE_STATUS } from '@zandian/contracts'

/** 平台名称映射(单一来源在 @pkg/config,前端 B2/B6 收敛,此处 re-export 维持既有导入路径) */
import { PLATFORM_LABELS, PLATFORM_META } from '@pkg/config'
export { PLATFORM_LABELS }

/**
 * 标签文本助手（.docs/11-25 多语言）：labelKey 优先经 t 解析；
 * 无 labelKey 的项（品牌/专有名词如 TMDB/AniList/豆瓣）回退 label（zh 原文）。
 * 渲染点统一 tagText(conf, t)，勿直接读 conf.label。
 */
export const tagText = (
  item: { label: string; labelKey?: string } | undefined,
  t: (key: string) => string,
): string => (item ? (item.labelKey ? t(item.labelKey) : item.label) : '')

/**
 * 选项数组翻译（filter 工厂/Select options 用）：带 labelKey 的项经 t 解析，
 * 无 key 项（品牌/接口回传文案）原样透传。
 */
export const translateOptions = <T extends { label: string; labelKey?: string }>(
  options: T[],
  t: (key: string) => string,
): T[] =>
  options.map(o => ({ ...o, label: o.labelKey ? t(o.labelKey) : o.label }))

/**
 * 平台名展示（PLATFORM_LABELS 纯值映射 → dict.platform.* i18n；
 * 未知平台/空值原样透传）。
 */
export const platformText = (platform: string | undefined | null, t: (key: string) => string): string =>
  platform && PLATFORM_LABELS[platform] ? t('dict.platform.' + platform) : (platform ?? '')

/**
 * C 端链接状态文本（LINK_STATUS 枚举 → dict.link.*；枚举外回退 dict.linkUnknown）。
 */
export const linkStatusText = (status: number, t: (key: string) => string): string =>
  status === LINK_STATUS.UNCHECKED
    ? t('dict.link.unchecked')
    : status === LINK_STATUS.VALID
      ? t('dict.link.valid')
      : status === LINK_STATUS.INVALID
        ? t('dict.link.invalid')
        : status === LINK_STATUS.ERROR
          ? t('dict.link.error')
          : t('dict.linkUnknown')

/** 管理端：平台标签（自 @pkg/config PLATFORM_META 派生——label/tagColor 真源在 META，勿手改） */
export const PLATFORM_TAG_LABEL: StatusTagConfig = Object.fromEntries(
  Object.entries(PLATFORM_META).map(([key, meta]) => [key, { label: meta.label, labelKey: `dict.platform.${key}`, color: meta.tagColor }])
) as StatusTagConfig

/** 平台筛选选项（Select 组件用） */
export const PLATFORM_OPTIONS = [
  { value: '', label: '全部平台', labelKey: 'dict.platformAll' },
  ...Object.entries(PLATFORM_LABELS).map(([value, label]) => ({
    value,
    label,
    labelKey: `dict.platform.${value}`,
  })),
]

/** C 端：链接状态文案 */
export const LINK_STATUS_LABEL: Record<number, string> = {
  [LINK_STATUS.UNCHECKED]: '待检测',
  [LINK_STATUS.VALID]: '有效',
  [LINK_STATUS.INVALID]: '已失效',
  [LINK_STATUS.ERROR]: '异常',
}

/** 管理端：资源状态标签（带颜色） */
export const SHARE_STATUS_TAG_LABEL: StatusTagConfig = {
  [SHARE_STATUS.ONLINE]: { label: '上架', labelKey: 'dict.shareStatus.online', color: 'green' },
  [SHARE_STATUS.OFFLINE]: { label: '已下架', labelKey: 'dict.shareStatus.offline', color: 'orange' },
  /** ⚠️ DELETED(2) 是前端哨兵值仅供筛选下拉展示：软删行 status 保持删除前的值，库里恒无 status=2 行。
   *  onInterceptRequest 把 status===2 翻译成后端 deleted='true'（deletedAt 维度），2 不会透传给后端 */
  [SHARE_STATUS.DELETED]: { label: '已删除', labelKey: 'dict.shareStatus.deleted', color: 'red' },
}

/** 管理端：链接状态标签（带颜色） */
export const LINK_STATUS_TAG_LABEL: StatusTagConfig = {
  [LINK_STATUS.UNCHECKED]: { label: '待检测', labelKey: 'dict.link.unchecked', color: 'default' },
  [LINK_STATUS.VALID]: { label: '有效', labelKey: 'dict.link.valid', color: 'green' },
  [LINK_STATUS.INVALID]: { label: '已失效', labelKey: 'dict.link.invalid', color: 'red' },
  [LINK_STATUS.ERROR]: { label: '异常', labelKey: 'dict.link.error', color: 'orange' },
}

/** 管理端：来源类型标签（带颜色） */
export const SOURCE_TYPE_TAG_LABEL: StatusTagConfig = {
  manual: { label: '手动', labelKey: 'dict.sourceType.manual', color: 'blue' },
  crawl: { label: '爬取', labelKey: 'dict.sourceType.crawl', color: 'purple' },
  import: { label: '导入', labelKey: 'dict.sourceType.import', color: 'geekblue' },
}

// PLATFORM_TAG_LABEL 已上移至本文件头部：自 @pkg/config PLATFORM_META 派生（2026-10-27 收敛）
// 色相语义备忘（真源 = META.tagColor）：蓝系（阿里/OneDrive）、橙系（夸克/115）、红系（百度/蓝奏）、绿系（123）

// ========== 管理端筛选项（从标签映射派生，保证文案与覆盖面单一来源） ==========

const toOptions = (config: StatusTagConfig, numeric = false) =>
  Object.entries(config).map(([value, { label, labelKey }]) => ({
    value: numeric ? Number(value) : value,
    label,
    labelKey,
  }))

/** 平台筛选选项 */
export const PLATFORM_TAG_OPTIONS = toOptions(PLATFORM_TAG_LABEL)

/** 资源状态筛选选项 */
export const SHARE_STATUS_TAG_OPTIONS = toOptions(SHARE_STATUS_TAG_LABEL, true)

/** 链接状态筛选选项 */
export const LINK_STATUS_TAG_OPTIONS = toOptions(LINK_STATUS_TAG_LABEL, true)

/** 来源类型筛选选项（含"全部"） */
export const SOURCE_TYPE_TAG_OPTIONS = [
  { value: 'all', label: '全部' },
  ...toOptions(SOURCE_TYPE_TAG_LABEL)
]

/** 0922 T6.3：AI 审查状态（CodeReview 状态机四态 + AiReviewService 流程态 + 未审查）
 *  2026-10-02 移除 no_tree：服务对无树资源写的是 passed + aiReviewResult.skipped='no_tree'，
 *  'no_tree' 状态值生产库 0 行，作为筛选项永远命中不了（死枚举清理） */
export const AI_REVIEW_STATUS_TAG_LABEL: Record<string, { label: string; labelKey?: string; color: string }> = {
  passed: { label: '通过', labelKey: 'dict.aiReview.passed', color: 'green' },
  unbound: { label: '误匹配', labelKey: 'dict.aiReview.unbound', color: 'orange' },
  suspicious: { label: '待人工', labelKey: 'dict.aiReview.suspicious', color: 'gold' },
  offline_illegal: { label: '违规下架', labelKey: 'dict.aiReview.offlineIllegal', color: 'red' },
  failed: { label: '审查失败', labelKey: 'dict.aiReview.failed', color: 'volcano' },
  content_blocked: { label: '内容屏蔽', labelKey: 'dict.aiReview.contentBlocked', color: 'magenta' },
  deleted_invalid: { label: '已删无效', labelKey: 'dict.aiReview.deletedInvalid', color: 'default' }
}

/** AI 审查状态筛选选项（含"全部"与"未审查"——未审查对应后端 __none__ 即 NULL） */
export const AI_REVIEW_STATUS_TAG_OPTIONS = [
  { value: '', label: '全部', labelKey: 'perm.common.all' },
  { value: '__none__', label: '未审查', labelKey: 'dict.aiReview.none' },
  ...toOptions(AI_REVIEW_STATUS_TAG_LABEL)
]

/** 2026-10-10：刮削匹配状态（标识影片信息是否走过外部 API 匹配刮削） */
export const META_MATCH_STATUS_TAG_LABEL: Record<string, { label: string; labelKey?: string; color: string }> = {
  unmatched: { label: '未刮削', labelKey: 'dict.metaMatch.unmatched', color: 'default' },
  matched: { label: '已匹配', labelKey: 'dict.metaMatch.matched', color: 'green' },
  not_found: { label: '查无', labelKey: 'dict.metaMatch.notFound', color: 'orange' }
}

/** 刮削匹配状态筛选选项（含"全部"） */
export const META_MATCH_STATUS_TAG_OPTIONS = [
  { value: '', label: '全部', labelKey: 'perm.common.all' },
  ...toOptions(META_MATCH_STATUS_TAG_LABEL)
]

/** 出品国家/地区筛选选项（ISO 3166-1 码 → 中文；2026-10-15 国家筛选需求，覆盖主要来源） */
export const ORIGIN_COUNTRY_OPTIONS = [
  { value: "CN", label: "中国大陆", labelKey: "dict.country.CN" },
  { value: "HK", label: "中国香港", labelKey: "dict.country.HK" },
  { value: "TW", label: "中国台湾", labelKey: "dict.country.TW" },
  { value: "US", label: "美国", labelKey: "dict.country.US" },
  { value: "KR", label: "韩国", labelKey: "dict.country.KR" },
  { value: "JP", label: "日本", labelKey: "dict.country.JP" },
  { value: "GB", label: "英国", labelKey: "dict.country.GB" },
  { value: "FR", label: "法国", labelKey: "dict.country.FR" },
  { value: "DE", label: "德国", labelKey: "dict.country.DE" },
  { value: "TH", label: "泰国", labelKey: "dict.country.TH" },
  { value: "IN", label: "印度", labelKey: "dict.country.IN" },
  { value: "CA", label: "加拿大", labelKey: "dict.country.CA" },
] as const;
/**
 * TMDB 类型完整白名单（与后端 config/shareEnums.ts 的 TMDB_GENRE_WHITELIST 同源镜像）。
 * 用途：作品页「相关资源」按类别推荐时，先把作品 genres 过滤到白名单内再下传——
 * 归一后的 tv 类目（动作冒险/科幻奇幻等）不在后端白名单，直接传会被后端忽略而退化成全量推荐。
 * 新增/删除类别时后端 shareEnums.ts 与本常量须同步。
 */
export const TMDB_GENRE_WHITELIST = [
  "剧情", "喜剧", "动作", "爱情", "科幻", "动画", "悬疑", "惊悚", "恐怖",
  "犯罪", "奇幻", "冒险", "战争", "歌舞", "历史", "西部", "传记", "运动", "灾难", "黑色电影",
  "纪录", "短片", "音乐", "家庭", "儿童", "现实", "武侠", "古装",
] as const;

/** R5 分类筛选：TMDB 类型选项（与后端 TMDB_GENRE_WHITELIST 白名单同源子集） */
export const TMDB_GENRE_OPTIONS = [
  { value: '', label: '全部类型', labelKey: 'perm.common.all' },
  { value: '科幻', label: '科幻', labelKey: 'dict.genre.科幻' },
  { value: '动作', label: '动作', labelKey: 'dict.genre.动作' },
  { value: '喜剧', label: '喜剧', labelKey: 'dict.genre.喜剧' },
  { value: '剧情', label: '剧情', labelKey: 'dict.genre.剧情' },
  { value: '悬疑', label: '悬疑', labelKey: 'dict.genre.悬疑' },
  { value: '惊悚', label: '惊悚', labelKey: 'dict.genre.惊悚' },
  { value: '恐怖', label: '恐怖', labelKey: 'dict.genre.恐怖' },
  { value: '犯罪', label: '犯罪', labelKey: 'dict.genre.犯罪' },
  { value: '爱情', label: '爱情', labelKey: 'dict.genre.爱情' },
  { value: '动画', label: '动画', labelKey: 'dict.genre.动画' },
  { value: '奇幻', label: '奇幻', labelKey: 'dict.genre.奇幻' },
  { value: '冒险', label: '冒险', labelKey: 'dict.genre.冒险' },
  { value: '战争', label: '战争', labelKey: 'dict.genre.战争' },
  { value: '纪录', label: '纪录', labelKey: 'dict.genre.纪录' },
]

/** R5 年代区间选项（映射 yearFrom/yearTo） */
export const YEAR_RANGE_OPTIONS = [
  { value: '', label: '全部年份', labelKey: 'dict.yearAll' },
  { value: '2024-', label: '2024 至今', labelKey: 'dict.year.y2024' },
  { value: '2020-2023', label: '2020 - 2023', labelKey: 'dict.year.y2020_2023' },
  { value: '2010-2019', label: '2010 - 2019', labelKey: 'dict.year.y2010_2019' },
  { value: '-2009', label: '2010 之前', labelKey: 'dict.year.yBefore2010' },
]

// ========== 侵权投诉（share_report） ==========

export const REPORT_STATUS_LABEL: Record<number, string> = {
  0: '待处理',
  1: '已处理',
  2: '已忽略'
}

export const REPORT_STATUS_TAG_CONFIG: Record<number, { label: string; labelKey?: string; color: string }> = {
  0: { label: '待处理', labelKey: 'dict.reportStatus.pending', color: 'warning' },
  1: { label: '已处理', labelKey: 'dict.reportStatus.handled', color: 'success' },
  2: { label: '已忽略', labelKey: 'dict.reportStatus.ignored', color: 'default' }
}

/** 投诉处理状态筛选选项 */
export const REPORT_STATUS_TAG_OPTIONS = [
  { value: 'all', label: '全部', labelKey: 'perm.common.all' },
  // 键与 label 与 REPORT_STATUS_LABEL 完全一致，走 StatusTagConfig 形态适配 toOptions 契约
  ...toOptions(REPORT_STATUS_TAG_CONFIG, true)
]

// ========== 条目管理（share_item 内容条目，后台管理） ==========

/** 条目状态（share_item.status）：0 = 显示 / 1 = 隐藏（C 端不可见） */
export const ITEM_STATUS = {
  SHOW: 0,
  HIDDEN: 1
} as const

/** 管理端：条目状态标签（带颜色） */
export const ITEM_STATUS_TAG_LABEL: StatusTagConfig = {
  [ITEM_STATUS.SHOW]: { label: '显示', labelKey: 'dict.itemStatus.show', color: 'green' },
  [ITEM_STATUS.HIDDEN]: { label: '隐藏', labelKey: 'dict.itemStatus.hide', color: 'orange' }
}

/** 条目状态筛选选项 */
export const ITEM_STATUS_TAG_OPTIONS = toOptions(ITEM_STATUS_TAG_LABEL, true)

/** 管理端：条目匹配状态标签（share_item.matchStatus） */
export const ITEM_MATCH_STATUS_TAG_LABEL: StatusTagConfig = {
  pending: { label: '待匹配', labelKey: 'dict.itemMatch.pending', color: 'default' },
  matched: { label: '已匹配', labelKey: 'dict.itemMatch.matched', color: 'green' },
  verified: { label: '已校验', labelKey: 'dict.itemMatch.verified', color: 'geekblue' },
  notFound: { label: '未找到', labelKey: 'dict.itemMatch.notFound', color: 'red' }
}

/** 匹配状态筛选选项 */
export const ITEM_MATCH_STATUS_TAG_OPTIONS = toOptions(ITEM_MATCH_STATUS_TAG_LABEL)

/** 管理端：条目内容类型标签（share_item.kind，与 AI 审查/AI 清洗的 kind 枚举一致） */
export const KIND_TAG_LABEL: StatusTagConfig = {
  movie: { label: '电影', labelKey: 'dict.kind.movie', color: 'geekblue' },
  tv: { label: '剧集', labelKey: 'dict.kind.tv', color: 'blue' },
  game: { label: '游戏', labelKey: 'dict.kind.game', color: 'purple' },
  book: { label: '书籍', labelKey: 'dict.kind.book', color: 'cyan' },
  comic: { label: '漫画', labelKey: 'dict.kind.comic', color: 'magenta' },
  software: { label: '软件', labelKey: 'dict.kind.software', color: 'gold' },
  course: { label: '课程', labelKey: 'dict.kind.course', color: 'orange' },
  music: { label: '音乐', labelKey: 'dict.kind.music', color: 'lime' },
  other: { label: '其他', labelKey: 'dict.kind.other', color: 'default' }
}

/** 内容类型筛选/表单选项 */
export const KIND_TAG_OPTIONS = toOptions(KIND_TAG_LABEL)

/** 管理端：条目外部来源标签（文案复用 TMDB_SOURCE_LABEL，追加 none = 无来源/标题键条目；
 *  键域 = item 侧 externalSource 值域——rawg 即 meta 侧 game 的 item 拼写，不存在 game 键） */
export const ITEM_EXTERNAL_SOURCE_TAG_LABEL: StatusTagConfig = {
  tmdb: { label: TMDB_SOURCE_LABEL.tmdb, color: 'blue' },
  anilist: { label: TMDB_SOURCE_LABEL.anilist, color: 'geekblue' },
  bangumi: { label: TMDB_SOURCE_LABEL.bangumi, color: 'purple' },
  rawg: { label: TMDB_SOURCE_LABEL.game, color: 'green' },
  googlebooks: { label: TMDB_SOURCE_LABEL.googlebooks, color: 'cyan' },
  douban: { label: TMDB_SOURCE_LABEL.douban, color: 'lime' },
  youku: { label: TMDB_SOURCE_LABEL.youku, color: 'orange' },
  hongguo: { label: TMDB_SOURCE_LABEL.hongguo, color: 'volcano' },
  custom: { label: TMDB_SOURCE_LABEL.custom, color: 'gold' },
  none: { label: '无', labelKey: 'dict.externalNone', color: 'default' }
}

/** 外部来源筛选/表单选项 */
export const ITEM_EXTERNAL_SOURCE_TAG_OPTIONS = toOptions(ITEM_EXTERNAL_SOURCE_TAG_LABEL)


// ==================== WS 实时任务事件 topic ====================
// 真源在 @zandian/contracts 的 WS_EVENT（与后端 realtime/eventKey.ts 同一常量，2026-11-04 C02 迁移），
// 此处 re-export 全量前缀与 buildEventKey 供新增订阅使用；下方 WS_TOPIC_PREFIX / taskEventKey
// 为既有消费方保留的 4 任务别名，前缀值与拼装一律从共享常量派生（不再手写字面前缀）

export { WS_EVENT, buildEventKey, type WsTaskEventPhase } from '@zandian/contracts'

export const WS_TOPIC_PREFIX = {
  linkCheck: WS_EVENT.SHARE_LINK_CHECK,
  fileTreeRefresh: WS_EVENT.SHARE_FILE_TREE_REFRESH,
  tmdbEnrich: WS_EVENT.SHARE_TMDB_ENRICH,
  aiReview: WS_EVENT.SHARE_AI_REVIEW,
} as const

export const taskEventKey = {
  linkCheck: (jobId: string, event: WsTaskEventPhase) => buildEventKey(WS_EVENT.SHARE_LINK_CHECK, jobId, event),
  fileTreeRefresh: (jobId: string, event: WsTaskEventPhase) => buildEventKey(WS_EVENT.SHARE_FILE_TREE_REFRESH, jobId, event),
  tmdbEnrich: (jobId: string, event: WsTaskEventPhase) => buildEventKey(WS_EVENT.SHARE_TMDB_ENRICH, jobId, event),
  aiReview: (runId: string, event: WsTaskEventPhase) => buildEventKey(WS_EVENT.SHARE_AI_REVIEW, runId, event),
}
