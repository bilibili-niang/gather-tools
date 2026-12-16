import {
  Column,
  DataType,
  Default,
  PrimaryKey,
  Table,
  AutoIncrement,
  CreatedAt,
  UpdatedAt
} from 'sequelize-typescript'
import { Model } from 'sequelize-typescript'

/**
 * URL 类型枚举
 */
export type SeoUrlType = 'static' | 'dynamic'

/**
 * URL 来源枚举
 */
export type SeoUrlSource = 'hardcoded' | 'system_page' | 'resume_public' | 'template_public'

/**
 * SEO URL 列表表
 * 维护可被搜索引擎收录的 URL 清单
 * 注意：本表不继承 BaseModel（BaseModel 用 UUID），按需求文档 §7 使用 BIGINT 自增 id
 */
@Table({
  tableName: 'seo_url_list',
  indexes: [
    { unique: true, fields: ['url'], name: 'seo_url_list_url_unique' },
    { fields: ['source', 'isActive'] },
    { fields: ['lastPushedAt'] }
  ]
})
export default class SeoUrlList extends Model {
  @PrimaryKey
  @AutoIncrement
  @Column({
    type: DataType.BIGINT,
    comment: '主键 ID'
  })
  declare id: number

  @Column({
    type: DataType.STRING(500),
    allowNull: false,
    comment: '完整 URL'
  })
  declare url: string

  @Column({
    type: DataType.ENUM('static', 'dynamic'),
    allowNull: false,
    comment: '静态页/动态页'
  })
  declare type: SeoUrlType

  @Column({
    type: DataType.STRING(50),
    allowNull: false,
    comment: '来源：hardcoded / system_page / resume_public / template_public'
  })
  declare source: SeoUrlSource

  @Default(1)
  @Column({
    type: DataType.TINYINT,
    allowNull: false,
    comment: '是否启用：1启用 0停用'
  })
  declare isActive: number

  @Column({
    type: DataType.DATE,
    allowNull: true,
    comment: '最近一次推送时间'
  })
  declare lastPushedAt: Date | null

  @CreatedAt
  @Column({
    type: DataType.DATE,
    allowNull: false,
    comment: '创建时间'
  })
  declare createdAt: Date

  @UpdatedAt
  @Column({
    type: DataType.DATE,
    allowNull: false,
    comment: '更新时间'
  })
  declare updatedAt: Date
}
