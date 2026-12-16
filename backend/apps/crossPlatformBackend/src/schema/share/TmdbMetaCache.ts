/**
 * TmdbMetaCache model - 多来源元数据匹配结果持久缓存（0922 T5.1）
 *
 * 需求：.docs/09-22/网盘资源需求优化文档.md §7 / §12 T5
 * 用户诉求「之前收录过的匹配信息存起来，下次刮削复用」——此前只有进程内 LRU（重启即失），
 * 本表把 TMDB/AniList/Bangumi/RAWG/GoogleBooks 的搜索结果与详情落库，刮削链路先查表再打 API。
 *
 * cacheKey 两类：
 *   id:<externalId>  详情类（fetchDetail：按外部平台 ID 取完整元数据）
 *   q:<规范化查询词> 搜索类（search：trim + 小写 + 去空格，对齐 TmdbIngestService 查重口径）
 *
 * 写入方：MetaCacheService（provider 调用返回后 upsert）；读取方：刮削/富化链路。
 * TTL：影视元数据 30 天、credits 类 7 天；淘汰按 retrievedAt（概率清理，见 MetaCacheService）。
 */
import { Table, Column, CreatedAt, DataType, Model, PrimaryKey } from 'sequelize-typescript'
import { v4 as uuidv4 } from 'uuid'

export interface TmdbMetaCacheAttributes {
  id: string
  /** 来源：tmdb / anilist / bangumi / game(RAWG) / googlebooks */
  source: string
  /** id:<externalId> 或 q:<规范化查询词> */
  cacheKey: string
  /** movie / tv / game / book / multi（搜索类缓存记 multi） */
  mediaType: string
  /** 标准化后的元数据 JSON（搜索类存结果数组，详情类存 TmdbMetaColumn 形态） */
  meta: Record<string, unknown>
  retrievedAt: Date
  hitCount: number
  createdAt: Date
}

@Table({
  tableName: 'tmdb_meta_cache',
  timestamps: true,
  updatedAt: false,
  paranoid: false,
  indexes: [
    // 唯一键建表级（不写列上）：防 sync({alter:true}) 产生重复索引（历史 bug slug_2..slug_62）
    { fields: ['source', 'cacheKey'], name: 'uk_tmdb_meta_cache_source_key', unique: true },
    { fields: ['retrievedAt'], name: 'idx_tmdb_meta_cache_retrieved' }
  ]
})
export default class TmdbMetaCache extends Model<TmdbMetaCacheAttributes> implements TmdbMetaCacheAttributes {
  @PrimaryKey
  @Column({
    type: DataType.CHAR(32),
    primaryKey: true,
    allowNull: false,
    defaultValue: () => uuidv4().replace(/-/g, '')
  })
  declare id: string

  @Column({ type: DataType.STRING(20), allowNull: false, comment: '来源：tmdb/anilist/bangumi/game/googlebooks' })
  declare source: string

  @Column({ type: DataType.STRING(200), allowNull: false, comment: 'id:<externalId> 或 q:<规范化查询词>' })
  declare cacheKey: string

  @Column({ type: DataType.STRING(10), allowNull: false, comment: 'movie/tv/game/book/multi' })
  declare mediaType: string

  @Column({ type: DataType.JSON, allowNull: false, comment: '标准化元数据（搜索类为结果数组）' })
  declare meta: Record<string, unknown>

  @Column({ type: DataType.DATE, allowNull: false, comment: '数据获取时间（TTL 淘汰基准）' })
  declare retrievedAt: Date

  @Column({ type: DataType.INTEGER, allowNull: false, defaultValue: 0, comment: '缓存命中次数（观测用）' })
  declare hitCount: number

  @CreatedAt
  declare createdAt: Date
}
