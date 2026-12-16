/**
 * ShareFilmMap model - 资源↔影片关联表（多对多，边上带属性）
 *
 * 需求：.docs/09-16/资源影片作品三级模型需求.md §7.1
 * 一条边 = 「该网盘资源含该影片」：isPrimary 承接 tmdbMeta 主绑定语义（每 share 至多一条 true）；
 * evidence 承接 works 项特有信息（覆盖季集/文件树路径摘要）。
 * 写入边界：爬取管线 + 管理员手工可写；审查引擎永不写（§7.3）。
 * 逻辑引用 shareId → share.id、filmId → share_film.id（不建物理外键，项目惯例）。
 */
import { Table, Column, CreatedAt, DataType, Model, PrimaryKey } from 'sequelize-typescript'
import { v4 as uuidv4 } from 'uuid'

export interface FilmMapEvidence {
  /** 此资源内该影片覆盖的季集合（tv 多季资源：一个资源对同一 tmdbId 逐季建多条边，此字段为该季证据） */
  coveredSeasons?: number[]
  /** 文件树路径摘要（识别依据，排查用） */
  paths?: string[]
}

export interface ShareFilmMapAttributes {
  id: string
  shareId: string
  filmId: string
  /** 是否该资源的主作品（承接 tmdbMeta 主绑定；每 share 至多一条 true） */
  isPrimary: boolean
  evidence: FilmMapEvidence | null
  createdAt: Date
}

@Table({
  tableName: 'share_film_map',
  timestamps: true,
  updatedAt: false,
  paranoid: false,
  indexes: [
    { fields: ['shareId', 'filmId'], name: 'uk_share_film_map_pair', unique: true },
    { fields: ['filmId', 'isPrimary'], name: 'idx_share_film_map_film_primary' },
    { fields: ['shareId', 'isPrimary'], name: 'idx_share_film_map_share_primary' }
  ]
})
export default class ShareFilmMap extends Model<ShareFilmMapAttributes> implements ShareFilmMapAttributes {
  @PrimaryKey
  @Column({
    type: DataType.CHAR(32),
    primaryKey: true,
    allowNull: false,
    defaultValue: () => uuidv4().replace(/-/g, '')
  })
  declare id: string

  @Column({ type: DataType.CHAR(32), allowNull: false, comment: '资源 share.id' })
  declare shareId: string

  @Column({ type: DataType.CHAR(32), allowNull: false, comment: '影片 share_film.id' })
  declare filmId: string

  @Column({ type: DataType.BOOLEAN, allowNull: false, defaultValue: false, comment: '是否该资源的主作品' })
  declare isPrimary: boolean

  @Column({ type: DataType.JSON, allowNull: true, comment: '边属性：覆盖季/文件树证据' })
  declare evidence: FilmMapEvidence | null

  @CreatedAt
  declare createdAt: Date
}
