/**
 * ShareItem model - 逻辑内容条目实体表（item 化模型核心表，规范化后）
 *
 * 需求：.docs/09-22/资源item化模型重构需求实现文档.md §5.1（0923-item-normalize 规范化改造）
 * 模型语义：一行 = 全站唯一的一个逻辑条目（「黑镜 S4」全站只有一行，不再按资源复制）。
 * 同一逻辑条目在多个资源出现的归并键 = groupKey（e:外部ID / t:标题 两类口径，见 shared/itemGroupKey.ts）；
 * 「哪些资源包含它」不再由本表表达，由 share_item_map 关联边表（itemId+shareId+evidence）承载。
 *
 * 与旧体系的关系（决策点见文档 §9）：
 * - externalId VARCHAR + externalSource 取代「伪 ID 塞 share_film.tmdbId」的 hack
 * - share_film / share_film_map 停写下线（数据保留）；share_series 数据完整保留
 * - 原 share_item 行上的 evidence / contentConfidence（资源内识别证据）随 shareId 一起迁到边表，
 *   本表只保留跨资源共享的条目级元数据（标题/刮削信息/海报等，全站一份）
 */
import { Table, Column, DataType, Model, PrimaryKey } from 'sequelize-typescript'
import { v4 as uuidv4 } from 'uuid'

/** 内容条目类型（对齐 ShareFilm.FilmMediaType 九枚举） */
export type ItemKind = 'movie' | 'tv' | 'game' | 'book' | 'comic' | 'software' | 'course' | 'music' | 'other'
/** ItemKind 运行时值组（审查 2026-10-08 F7：枚举判断/Op.in 引用此常量，禁止散落字面量数组） */
export const ITEM_KINDS = ['movie', 'tv', 'game', 'book', 'comic', 'software', 'course', 'music', 'other'] as const satisfies readonly ItemKind[]

/** 外部元数据来源可搜索值（externalSource 用；与 META_SOURCES 的唯一差异：game 在 item 侧拼写为 rawg，见 toExternalSource） */
export const ITEM_EXTERNAL_SOURCE_VALUES = ['tmdb', 'rawg', 'googlebooks', 'anilist', 'bangumi', 'youku', 'douban', 'hongguo'] as const

/** 外部元数据来源（externalSource 取值；+custom=自定义条目 / none=无外部来源的标题键条目） */
export type ItemExternalSource = (typeof ITEM_EXTERNAL_SOURCE_VALUES)[number] | 'custom' | 'none'

/** 刮削/校验状态（matchStatus 取值） */
export type ItemMatchStatus = 'pending' | 'matched' | 'verified' | 'notFound'

/** 文件树证据（识别依据；paths 为资源内相对路径集合）——条目级归一形态，挂在 share_item_map 边上 */
export interface ItemEvidence {
  paths: string[]
  sizeHint?: string
  /** 手动匹配附加边标记（管理员多选人工断言，无文件树证据路径）；
   *  必须随 mergeEdgeEvidence 保留——否则空 paths 重合并会归零成 null 边，
   *  被主绑定重绑的镜像边清理（upsertPrimaryItem 只摘 evidence=null 边）误伤 */
  manual?: boolean
}

export interface ShareItemAttributes {
  id: string
  /** 归属作品 id（share_work.id，生成后不可变）。2026-12-10 身份改造：URL 用此而非派生的 groupKey。
   * 回填期为可空，回填完成后迁移置 NOT NULL。 */
  workId: string
  /** 全站归并键（itemGroupKey 产出；e:<source>:<externalId>:<season> 或 t:<规整标题>:<kind>:<season>），全表唯一。
   * 仅作 item 层外部源归并（防同 ID 重复建条），不再承担作品身份；重匹配可变化。 */
  groupKey: string
  /** 条目名（清洗后，如「蜘蛛侠1」「绝命毒师 第2季」） */
  title: string
  kind: ItemKind
  /** tv 季号；0=无季概念（movie/game/book 等） */
  seasonNumber: number
  externalSource: ItemExternalSource
  /** tmdbId / RAWG id / googlebooks volumeId 等，字符串统一承载 */
  externalId: string
  /** pending=未刮削 matched=接口命中 verified=已有信息经校验复用 notFound=未找到 */
  matchStatus: ItemMatchStatus
  /** 刮削/校验置信度 0~1 */
  matchConfidence: number | null
  verifiedAt: Date | null
  originalTitle: string | null
  year: number | null
  releaseDate: string | null
  posterPath: string | null
  overview: string | null
  voteAverage: number | null
  genres: string[] | null
  originCountries: string[] | null
  /** 领域差异元数据（作者/出版社/卷数/sizeHint 等） */
  extraMeta: Record<string, unknown> | null
  /** 0=正常 1=隐藏（垃圾条目） */
  status: number
  createdAt: Date
  updatedAt: Date
}

@Table({
  tableName: 'share_item',
  timestamps: true,
  updatedAt: true,
  paranoid: false,
  indexes: [
    // 全站归并键（一行=一个逻辑条目）——唯一索引必须表级定义（§17.13 教训），禁止列上 unique
    { fields: ['groupKey'], name: 'uk_share_item_group_key', unique: true },
    // 作品身份索引（2026-12-10）：按 workId 聚合一个作品的全部季条目
    { fields: ['workId'], name: 'idx_share_item_work' },
    { fields: ['externalSource', 'externalId'], name: 'idx_share_item_external' },
    { fields: ['kind'], name: 'idx_share_item_kind' },
    { fields: ['status'], name: 'idx_share_item_status' }
  ]
})
export default class ShareItem extends Model<ShareItemAttributes> implements ShareItemAttributes {
  @PrimaryKey
  @Column({
    type: DataType.CHAR(32),
    primaryKey: true,
    allowNull: false,
    defaultValue: () => uuidv4().replace(/-/g, '')
  })
  declare id: string

  @Column({ type: DataType.CHAR(32), allowNull: true, comment: '归属作品 id（share_work.id，不可变）；回填后置 NOT NULL' })
  declare workId: string

  @Column({ type: DataType.STRING(191), allowNull: false, comment: '全站归并键（itemGroupKey 产出，全表唯一）；仅 item 层归并，重匹配可变化' })
  declare groupKey: string

  @Column({ type: DataType.STRING(200), allowNull: false, comment: '条目名（清洗后）' })
  declare title: string

  // 索引统一表级定义（见 @Table.indexes），列级 @Index 与表级同名会重复建索引
  @Column({ type: DataType.STRING(10), allowNull: false, defaultValue: 'other' })
  declare kind: ItemKind

  @Column({ type: DataType.INTEGER, allowNull: false, defaultValue: 0, comment: 'tv 季号；0=无季概念' })
  declare seasonNumber: number

  @Column({ type: DataType.STRING(20), allowNull: false, defaultValue: 'none' })
  declare externalSource: ItemExternalSource

  @Column({ type: DataType.STRING(64), allowNull: false, defaultValue: '', comment: 'tmdbId/RAWG id/volumeId 等' })
  declare externalId: string

  @Column({ type: DataType.STRING(20), allowNull: false, defaultValue: 'pending' })
  declare matchStatus: ItemMatchStatus

  @Column({ type: DataType.DOUBLE, allowNull: true, comment: '刮削/校验置信度 0~1' })
  declare matchConfidence: number | null

  @Column({ type: DataType.DATE, allowNull: true })
  declare verifiedAt: Date | null

  @Column({ type: DataType.STRING(200), allowNull: true })
  declare originalTitle: string | null

  @Column({ type: DataType.INTEGER, allowNull: true })
  declare year: number | null

  @Column({ type: DataType.STRING(10), allowNull: true, comment: '上映/首播/发行日期 YYYY-MM-DD' })
  declare releaseDate: string | null

  @Column({ type: DataType.STRING(500), allowNull: true })
  declare posterPath: string | null

  @Column({ type: DataType.TEXT, allowNull: true })
  declare overview: string | null

  @Column({ type: DataType.DOUBLE, allowNull: true })
  declare voteAverage: number | null

  @Column({ type: DataType.JSON, allowNull: true })
  declare genres: string[] | null
  declare originCountries: string[] | null

  @Column({ type: DataType.JSON, allowNull: true, comment: '作者/出版社/卷数/sizeHint 等领域差异' })
  declare extraMeta: Record<string, unknown> | null

  // 索引统一表级定义（见 @Table.indexes）
  @Column({ type: DataType.TINYINT, allowNull: false, defaultValue: 0, comment: '0=正常 1=隐藏' })
  declare status: number

  declare createdAt: Date
  declare updatedAt: Date
}
