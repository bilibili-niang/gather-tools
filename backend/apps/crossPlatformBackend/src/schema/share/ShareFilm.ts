/**
 * ShareFilm model - 影片表（一部 movie / 一季 tv）
 *
 * 需求：.docs/09-16/资源影片作品三级模型需求.md §7.1
 * 粒度 = works 的 item 粒度；唯一键 (tmdbId, mediaType, seasonNumber)。
 * ⚠️ seasonNumber 用 0 表示「无季概念」（movie/game）而非 NULL——
 * MySQL 唯一索引对 NULL 不去重，NULL 会让同 tmdbId 的 movie 可重复插入。
 * TMDB 元数据单一事实来源（从 works/tmdbMeta 迁移；刷新任务只动本表）。
 */
import { Table, Column, DataType, Model, PrimaryKey } from 'sequelize-typescript'
import { v4 as uuidv4 } from 'uuid'

/**
 * 内容作品类型枚举（AI 资源类型清洗需求 .docs/09-20）：
 * 影视沿用 movie/tv/game；非影视内容（book/comic/software/course/music/other）
 * 由 CodeReview kind 粗分 + LLM 兜底判定写入，领域 API 元数据可用时补全，否则纯文本展示。
 */
export type FilmMediaType = 'movie' | 'tv' | 'game' | 'book' | 'comic' | 'software' | 'course' | 'music' | 'other'

/** 元数据来源（contentTypeSource 取值；rule = CodeReview 规则引擎、llm = LLM 兜底判定） */
export type FilmContentTypeSource = 'tmdb' | 'anilist' | 'bangumi' | 'rawg' | 'googlebooks' | 'llm' | 'rule'

export interface ShareFilmAttributes {
  id: string
  /** 非 TMDB 内容为 0；与 seasonNumber/mediaType 构成唯一键。⚠️ BIGINT：custom 来源伪 ID 为 13 位时间戳，负数为站内伪影片 */
  tmdbId: number
  mediaType: FilmMediaType
  /** 0=无季概念（movie/game）；tv 逐季 1..n */
  seasonNumber: number
  /** 影片名（含季标，如「绝命毒师 第2季」） */
  title: string
  originalTitle: string | null
  releaseDate: string | null
  year: number | null
  posterPath: string | null
  backdropPath: string | null
  overview: string | null
  voteAverage: number | null
  genres: string[] | null
  /** 出品国家/地区 ISO 3166-1 码数组（如 ['CN','US']；2026-10-15 国家筛选需求，TMDB 详情 origin_country 单一事实来源） */
  originCountries: string[] | null
  /** （冗余加速）该影片当前在线资源版本数，写 map 时维护 */
  onlineVersionCount: number
  /** 季/部所属 TMDB collection id（P4：movie+tv 详情 belongs_to_collection 都会填；季行继承整剧行） */
  collectionId: number | null
  /** TMDB 合集名冗余展示字段（与 collectionId 同源） */
  collectionName: string | null
  /** 元数据来源标记（与 share.tmdbMeta.source 同枚举；tid=0 时为 'custom'） */
  source: string
  /** 内容类型判定来源（AI 资源类型清洗：rule=规则引擎 / llm=LLM 兜底 / 领域 API 标识；空=存量影视行） */
  contentTypeSource: FilmContentTypeSource | null
  /** 内容类型判定置信度 0~1（LLM 兜底判定产出；空=未判定） */
  contentConfidence: number | null
  /** 领域差异元数据（书籍作者/出版社、漫画卷数等，不强拆列） */
  extraMeta: Record<string, unknown> | null
  createdAt: Date
  updatedAt: Date
  deletedAt: Date | null
}

@Table({
  tableName: 'share_film',
  paranoid: true,
  timestamps: true,
  indexes: [
    { fields: ['tmdbId', 'mediaType', 'seasonNumber'], name: 'uk_share_film_tmdb_season', unique: true },
    { fields: ['title'], name: 'idx_share_film_title' }
  ]
})
export default class ShareFilm extends Model<ShareFilmAttributes> implements ShareFilmAttributes {
  @PrimaryKey
  @Column({
    type: DataType.CHAR(32),
    primaryKey: true,
    allowNull: false,
    defaultValue: () => uuidv4().replace(/-/g, '')
  })
  declare id: string


  @Column({ type: DataType.BIGINT, allowNull: false, defaultValue: 0 })
  declare tmdbId: number

  @Column({ type: DataType.STRING(10), allowNull: false, defaultValue: 'movie' })
  declare mediaType: FilmMediaType

  @Column({ type: DataType.INTEGER, allowNull: false, defaultValue: 0, comment: '0=无季概念（movie/game）；tv 为 1..n' })
  declare seasonNumber: number

  @Column({ type: DataType.STRING(200), allowNull: false })
  declare title: string

  @Column({ type: DataType.STRING(200), allowNull: true })
  declare originalTitle: string | null

  /** 上映/首播日期 YYYY-MM-DD */
  @Column({ type: DataType.STRING(10), allowNull: true })
  declare releaseDate: string | null

  @Column({ type: DataType.INTEGER, allowNull: true })
  declare year: number | null

  @Column({ type: DataType.STRING(500), allowNull: true })
  declare posterPath: string | null

  @Column({ type: DataType.STRING(500), allowNull: true })
  declare backdropPath: string | null

  @Column({ type: DataType.STRING(4000), allowNull: true })
  declare overview: string | null

  @Column({ type: DataType.DOUBLE, allowNull: true })
  declare voteAverage: number | null

  @Column({ type: DataType.JSON, allowNull: true })
  declare genres: string[] | null

  @Column({ type: DataType.JSON, allowNull: true })
  declare originCountries: string[] | null

  @Column({ type: DataType.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 })
  declare onlineVersionCount: number

  @Column({ type: DataType.INTEGER, allowNull: true, comment: '所属 TMDB 合集 id（P4：季/部与整剧同 collection）' })
  declare collectionId: number | null

  @Column({ type: DataType.STRING(200), allowNull: true, comment: 'TMDB 合集名冗余展示' })
  declare collectionName: string | null

  @Column({ type: DataType.STRING(20), allowNull: false, defaultValue: 'tmdb' })
  declare source: string

  @Column({
    type: DataType.STRING(20),
    allowNull: true,
    comment: '内容类型判定来源：rule/llm/tmdb/anilist/bangumi/rawg/googlebooks；空=存量影视行'
  })
  declare contentTypeSource: FilmContentTypeSource | null

  @Column({ type: DataType.DOUBLE, allowNull: true, comment: '内容类型判定置信度 0~1；空=未判定' })
  declare contentConfidence: number | null

  @Column({ type: DataType.JSON, allowNull: true, comment: '领域差异元数据（书籍作者/出版社等，不强拆列）' })
  declare extraMeta: Record<string, unknown> | null

  declare createdAt: Date
  declare updatedAt: Date
  declare deletedAt: Date | null
}
