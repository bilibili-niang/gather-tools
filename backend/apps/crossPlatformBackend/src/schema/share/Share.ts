/**
 * Share model - 分享主表
 *
 * Story: 1-2-schema-model (AC #2, #3, #4, #5, #7)
 * 字段定义：PRD v0.1 §3.3.1
 */

import { Table, Column, DataType, Model, PrimaryKey } from 'sequelize-typescript'
import { v4 as uuidv4 } from 'uuid'

export interface ShareAttributes {
  id: string
  userId: string
  title: string
  url: string
  urlHash: string
  platform: string
  extractCode: string | null
  status: number
  /** 链接健康状态：0=未检测 / 1=有效 / 2=失效 / 3=检测异常（网络/风控）。与运营状态 status 正交 */
  linkStatus: number
  /** 最后一次复检时间（含检测异常的尝试，每次检测都刷新） */
  linkCheckedAt: Date | null
  /** 最近一次检测的判定依据原文，用于排查误判 */
  linkCheckReason: string | null
  viewCount: number
  /** 来源类型：'manual' = 用户手动发布, 'crawl' = 网盘爬取 */
  sourceType: string
  /** 关联的爬取任务 ID（仅 sourceType='crawl' 时有值） */
  taskId: string | null
  /** 搜索关键词（仅 crawl 来源有值） */
  searchQuery: string | null
  /** 链接来源标记：search_url = 搜索结果URL, search_text = 搜索结果文本 */
  source: string | null
  /** 网盘分享内容文件树（crawl 来源探测产物）：{ version, tree, fileCount, totalSize, probedAt } */
  fileTree: FileTreeColumn | null
  /** TMDB 影视元数据（标题富化产物）：{ tmdbId, mediaType, title, posterPath, ... , retrievedAt } */
  tmdbMeta: TmdbMetaColumn | null
  /** 是否手动匹配 TMDB（手动绑定后为 true，自动匹配逻辑跳过） */
  manualMatch: boolean
  /** AI 审查状态（.temp/share-ai-review 脚本写入）：passed / offline_illegal / unbound / suspicious / failed */
  aiReviewStatus: string | null
  /** AI 审查结果（JSON）：分类/匹配/违法三项结论 + 证据链；works 字段 P5-8.5 后停写，作品清单改读 share_film_map */
  aiReviewResult: Record<string, any> | null
  /** AI 审查时间 */
  aiReviewedAt: Date | null
  createdAt: Date
  updatedAt: Date
  deletedAt: Date | null
}

/**
 * share.fileTree 列存储结构（2026-09-03 爬取内容探测）
 * tree 节点：{ name, type: 'dir'|'file', size?, children? }
 */
export interface FileTreeColumn {
  /** 结构版本号，字段演进时递增 */
  version: number
  /** 目录树根节点（单文件夹包裹的分享，根即该文件夹；单文件分享根即该文件——2026-10-09 起） */
  tree: FileTreeNode | null
  /** 文件+目录总数（平台 API 直出，树被截断时以它为准） */
  fileCount: number | null
  /** 全部文件字节总和（平台不给或部分给时为 null） */
  totalSize: number | null
  /** 探测时间 ISO 字符串 */
  probedAt: string
  /** 树是否因上限被截断（深度/条目超限） */
  truncated: boolean
}

export interface FileTreeNode {
  name: string
  type: 'dir' | 'file'
  /** 文件字节大小；目录无此字段 */
  size?: number
  children?: FileTreeNode[]
  /** 平台侧文件 ID（2026-10-05 夸克探测写入）：前端深链网盘定位/播放该文件用 */
  fid?: string
}

/** 影视元数据来源（2026-10-09 收口：类型派生自 config/shareEnums META_SOURCES 真源；import 引入本地作用域 + 再导出保持既有 import 路径不变） */
import type { SearchableMetaSource, TmdbMetaSource } from '@/config/shareEnums'
export type { TmdbMetaSource, SearchableMetaSource }

/**
 * share.tmdbMeta 列存储结构（2026-09-03 TMDB 标题富化；2026-09-09 多来源改造）
 * notFound = true 表示查过但无结果，落库防止反复空查；超过 notFoundRetryDays 可重试
 */
export interface TmdbMetaColumn {
  /** 外部平台 ID：source=tmdb 为 TMDB id，source=bangumi 为条目 id（notFound 时为 0）；source=custom 为绑定时生成的唯一伪 ID（时间戳，保证作品聚合独立成组） */
  tmdbId: number
  /** 元数据来源，缺省视为 tmdb */
  source?: TmdbMetaSource
  /** movie | tv | game | book（game = RAWG；book = Google Books） */
  mediaType: 'movie' | 'tv' | 'game' | 'book'
  /** 中文标题（zh-CN / Bangumi name_cn） */
  title: string
  originalTitle: string | null
  /** 上映/首播日期 YYYY-MM-DD */
  releaseDate: string | null
  /** 年份（releaseDate 前 4 位，冗余存便于列表展示） */
  year: number | null
  /** 海报：TMDB 为相对路径（前端走代理拼接），其他平台为完整 URL（tmdbImageUrl 对 http 开头原样透传） */
  posterPath: string | null
  /** 背景图相对路径（w780） */
  backdropPath: string | null
  /** 简介（zh-CN / Bangumi summary） */
  overview: string
  /** 评分 0-10（TMDB vote_average / Bangumi rating.score） */
  voteAverage: number | null
  /** 类型名数组，如 ['科幻','冒险'] */
  genres: string[]
  /** 出品国家/地区 ISO 3166-1 码数组（如 ['CN','US']；2026-10-15 国家筛选需求采集） */
  originCountry?: string[] | null
  /** 查询无结果标记（此时仅 retrievedAt 有意义） */
  notFound?: boolean
  /** TMDB 合集 id（movie 详情 belongs_to_collection 白拿；三级模型 P1 采集产物，tv 无此字段） */
  collectionId?: number | null
  /** TMDB 合集名（与 collectionId 同源） */
  collectionName?: string | null
  /** 片长（分钟；movie runtime / tv episode_run_time 首项；2026-12-10 详情页需求） */
  runtime?: number | null
  /** 语言（zh-CN 名称，如 ['汉语普通话','英语']；spoken_languages 采集） */
  spokenLanguages?: string[] | null
  /** 原始语言 ISO 639-1（如 'zh'、'en'） */
  originalLanguage?: string | null
  /** 演职员（2026-12-10 详情页需求：append_to_response=credits 采集，只存展示必需子集） */
  credits?: TmdbCredits | null
  /** 拉取时间 ISO 字符串 */
  retrievedAt: string
}

/** 演员（TMDB cast 子集） */
export interface TmdbCreditCast {
  /** TMDB person id（头像路径缺省时前端可拼占位） */
  id: number
  name: string
  /** 角色名（zh-CN 下可能为空串） */
  character: string
  /** 头像相对路径（w185 等尺寸由前端拼接） */
  profilePath: string | null
  /** TMDB 原始排序（主演在前） */
  order: number
}

/** 职员（TMDB crew 子集，只留展示价值高的岗位） */
export interface TmdbCreditCrew {
  id: number
  name: string
  /** 岗位，如 Director / Writer / Screenplay / Producer */
  job: string
  /** 部门，如 Directing / Writing / Production */
  department: string
  profilePath: string | null
}

/** 演职员聚合（cast 按 order 截断，crew 按关键岗位过滤去重） */
export interface TmdbCredits {
  cast: TmdbCreditCast[]
  crew: TmdbCreditCrew[]
}

/**
 * 刮削匹配状态（2026-10-10，aliyunpanshare Excel 导入需求；2026-12-09 语义修复）：
 * 标识资源是否被识别出作品身份——区分「原始信息」与「已匹配的元数据」。
 * unmatched=从未刮削 / matched=主绑定命中**或条目层已命中外部平台** / not_found=查过且全源无结果。
 * 判定口径统一收口在 schema/share/matchStatus（纯函数，零依赖），本文件只做再导出与旧签名兼容：
 * 写入点必须同步写本列，且涉及条目证据的路径应调用 resolveMetaMatchStatus(meta, items)。
 */
import type { MetaMatchStatus } from './matchStatus'
export type { MetaMatchStatus } from './matchStatus'
export {
  resolveMetaMatchStatus,
  hasExternalMatchedItem,
  pickMatchedExternalItem,
  pickBestEvidenceItem,
  titlesAlign,
  isExternalItemMatched
} from './matchStatus'

/**
 * 由 tmdbMeta 派生刮削状态（旧签名兼容层）。
 * 注意：本函数只看得见主绑定，看不到条目证据——条目层命中但主绑定仍是 notFound 占位的资源，
 * 必须用 resolveMetaMatchStatus(meta, items) 才能得到正确结论（见 ItemService.recomputeShareMetaStatus）。
 */
export function metaMatchStatusOf(meta: TmdbMetaColumn | null | undefined): MetaMatchStatus {
  if (!meta) return 'unmatched'
  return meta.notFound ? 'not_found' : 'matched'
}

@Table({
  tableName: 'share',
  paranoid: true,
  timestamps: true,
  indexes: [
    { fields: ['userId'], name: 'idx_share_userId' },
    { fields: ['platform'], name: 'idx_share_platform' },
    { fields: ['status', 'createdAt'], name: 'idx_share_status_createdAt' },
    { fields: ['urlHash'], name: 'uk_share_urlHash', unique: true },
    { fields: ['sourceType', 'taskId'], name: 'idx_share_sourceType_taskId' },
    // 2026-10-04 冗余清理：删除 idx_share_title（title 仅双侧 %LIKE% 与 LOWER(REPLACE()) IN
    // 查询，索引无消费）与 idx_share_status_viewCount（DB 悬空，模型从未定义）——DDL 已执行
    // 列表排序口径是 [[sortField,'DESC'],['id','ASC']]（ShareService.list / ShareRepository 公开口径）。
    // 混合方向 + id 次键无法用普通升序索引逆向扫描（会退化成 filesort 把整行含 fileTree 大 JSON
    // 塞进 sort buffer → Out of sort memory），必须显式建成降序复合索引。
    // 注意：Sequelize v6 索引字段只认 { name, order } 对象写法，['col','DESC'] 元组形式不受支持。
    { fields: [{ name: 'sourceType' }, { name: 'viewCount', order: 'DESC' }, { name: 'id', order: 'ASC' }], name: 'idx_share_sourceType_viewCount_id' },
    { fields: [{ name: 'sourceType' }, { name: 'createdAt', order: 'DESC' }, { name: 'id', order: 'ASC' }], name: 'idx_share_sourceType_createdAt_id' },
    { fields: [{ name: 'sourceType' }, { name: 'updatedAt', order: 'DESC' }, { name: 'id', order: 'ASC' }], name: 'idx_share_sourceType_updatedAt_id' },
    // 2026-10-04 列表接口极致优化：管理端常用筛选列 + createdAt 排序的组合索引——
    // 筛选+排序查询此前退化为「全扫描 + filesort」（实测 aiReviewStatus 筛选服务端 961ms、
    // 最好 207ms 最差 2233ms），等值列进组合索引后按索引序直出免排序。
    // fileTree JSON 类筛选（codeStatus/hasTree/genre/year）无法走普通索引，量级 1.5 万行可接受
    { fields: [{ name: 'sourceType' }, { name: 'aiReviewStatus' }, { name: 'createdAt', order: 'DESC' }, { name: 'id', order: 'ASC' }], name: 'idx_share_sourceType_aiReview_createdAt_id' },
    { fields: [{ name: 'sourceType' }, { name: 'linkStatus' }, { name: 'createdAt', order: 'DESC' }, { name: 'id', order: 'ASC' }], name: 'idx_share_sourceType_linkStatus_createdAt_id' },
    { fields: [{ name: 'sourceType' }, { name: 'status' }, { name: 'createdAt', order: 'DESC' }, { name: 'id', order: 'ASC' }], name: 'idx_share_sourceType_status_createdAt_id' },
    { fields: [{ name: 'sourceType' }, { name: 'platform' }, { name: 'createdAt', order: 'DESC' }, { name: 'id', order: 'ASC' }], name: 'idx_share_sourceType_platform_createdAt_id' }
  ]
})
export default class Share extends Model<ShareAttributes> implements ShareAttributes {
  @PrimaryKey
  @Column({
    type: DataType.CHAR(32),
    primaryKey: true,
    allowNull: false,
    defaultValue: () => uuidv4().replace(/-/g, '')
  })
  declare id: string

  @Column({ type: DataType.CHAR(32), allowNull: false })
  declare userId: string

  @Column({ type: DataType.STRING(200), allowNull: false })
  declare title: string

  /** 2026-10-04 扩列：水位实测 991/1000 告急，爬虫长链会溢出（DDL 已随 .temp/db-cleanup/ 执行） */
  @Column({ type: DataType.STRING(2000), allowNull: false })
  declare url: string

  /** SHA-256(url) 十六进制，用于应用层查重去重。详见 ENG-002。 */
  @Column({ type: DataType.CHAR(64), allowNull: false, defaultValue: '' })
  declare urlHash: string

  /** 平台枚举：ALIYUN / QUARK / BAIDU / PAN_115 / LANZOU / PAN_123 / ONEDRIVE / GOOGLE / OTHER */
  @Column({ type: DataType.STRING(30), allowNull: false })
  declare platform: string

  @Column({ type: DataType.STRING(50), allowNull: true })
  declare extractCode: string | null

  /** 0=上架 / 1=已下架 / 2=已删除 */
  @Column({ type: DataType.TINYINT, allowNull: false, defaultValue: 0 })
  declare status: number

  /** 链接健康状态：0=未检测 / 1=有效 / 2=失效 / 3=检测异常（网络/风控）。与运营状态 status 正交 */
  @Column({ type: DataType.TINYINT, allowNull: false, defaultValue: 0 })
  declare linkStatus: number

  /** 最后一次复检时间（含检测异常的尝试，每次检测都刷新） */
  @Column({ type: DataType.DATE, allowNull: true })
  declare linkCheckedAt: Date | null

  /** 最近一次检测的判定依据原文，用于排查误判 */
  @Column({ type: DataType.STRING(255), allowNull: true })
  declare linkCheckReason: string | null

  @Column({ type: DataType.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 })
  declare viewCount: number

  /** 来源类型：'manual' = 用户手动发布, 'crawl' = 网盘爬取 */
  @Column({ type: DataType.STRING(20), allowNull: false, defaultValue: 'manual' })
  declare sourceType: string

  /** 关联的爬取任务 ID（仅 sourceType='crawl' 时有值） */
  @Column({ type: DataType.CHAR(32), allowNull: true })
  declare taskId: string | null

  /** 搜索关键词（仅 crawl 来源有值） */
  @Column({ type: DataType.STRING(500), allowNull: true })
  declare searchQuery: string | null

  /** 链接来源标记（值域真源 config/shareEnums.ts SHARE_SOURCES，语义标签见 SHARE_SOURCE_LABELS：
   *  telegram=频道监听 / page_html=搜索正文提链 / search_text=搜索标题行 / search_url=搜索直链） */
  @Column({ type: DataType.STRING(50), allowNull: true })
  declare source: string | null

  /** 网盘分享内容文件树（JSON，探测产物，见 FileTreeColumn） */
  @Column({ type: DataType.JSON, allowNull: true })
  declare fileTree: FileTreeColumn | null

  /**
   * 主作品绑定（JSON，见 TmdbMetaColumn）——四项职责（2026-09-15 定位收口）：
   * ① C 端卡片/详情展示富化唯一来源（海报/年份/评分/简介）
   * ② 作品聚合的兜底锚点（未审资源无 works 时仍可按 tmdbId 聚合）
   * ③ 爬取去重键（tmdbIngest 库存过滤 tmdbMeta->>'$.tmdbId' + 归一化 title）
   * ④ 审查匹配基线（works 内容清单与本绑定不一致 → mismatch/unbound 交人工重绑）
   * 写入边界：只有爬取管线（titleMatcher/富化）与管理员手动绑定可写，审查引擎永不写
   */
  @Column({ type: DataType.JSON, allowNull: true })
  declare tmdbMeta: TmdbMetaColumn | null

  /** 是否手动匹配 TMDB（手动绑定后为 true，自动匹配逻辑跳过） */
  @Column({ type: DataType.BOOLEAN, allowNull: false, defaultValue: false })
  declare manualMatch: boolean

  /**
   * 刮削匹配状态（2026-10-10）：unmatched=未刮削 / matched=API 匹配成功 / not_found=查过无结果。
   * 派生自 tmdbMeta（见 metaMatchStatusOf），所有写 tmdbMeta 的路径必须同步写本列；
   * 与 tmdbMeta 双写是为列表筛选免 JSON 解析（35k 行扫 JSON 列代价高）。
   */
  @Column({ type: DataType.STRING(16), allowNull: false, defaultValue: 'unmatched' })
  declare metaMatchStatus: MetaMatchStatus

  /**
   * 资源审查状态（2026-09-14 落列；2026-09-15 起双引擎：code 纯规则 / llm LLM 网关）：
   * passed=通过 / offline_illegal=违法下架 / unbound=误匹配待重绑 / suspicious=待人工 /
   * failed=审查失败 / content_blocked=敏感拒审 / deleted_invalid=小树全空软删
   * ⚠️ 必须在模型中定义：sync({alter:true}) 会删除模型外自建的列（2026-09-14 实锤）
   */
  @Column({ type: DataType.STRING(32), allowNull: true })
  declare aiReviewStatus: string | null

  /**
   * 审查结果（JSON）：分类/匹配/违法三项结论 + 置信度证据链 + works 作品清单 + engine 来源标记。
   * works = 资源内容清单（一等数据源）：一个网盘资源可含多部作品/多季（逐季一项、
   * 含富化后完整 TMDB 元数据），作品页聚合与详情页「包含作品」区以此驱动；
   * 与 tmdbMeta（主绑定）不一致即 unbound 待人工重绑
   */
  @Column({ type: DataType.JSON, allowNull: true })
  declare aiReviewResult: Record<string, any> | null

  /** AI 审查时间 */
  @Column({ type: DataType.DATE, allowNull: true })
  declare aiReviewedAt: Date | null

  declare createdAt: Date
  declare updatedAt: Date
  declare deletedAt: Date | null
}