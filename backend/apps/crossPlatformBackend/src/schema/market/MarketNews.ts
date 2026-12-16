import { Table, Column, DataType, Model, PrimaryKey, AutoIncrement } from 'sequelize-typescript'

export interface MarketNewsAttributes {
  id: number
  direction: string
  source: string
  title: string
  summary: string | null
  url: string | null
  publishedAt: Date | null
  multiSourceConfirmed: boolean
  extra: any
  createdAt: Date
  updatedAt: Date
}

/**
 * 市场新闻表（市场情报自动化 Workflow）
 *
 * 唯一键 = source + title + publishedAt：同源同条防重；
 * 跨源标题相似度去重在 parser 层完成并打 multiSourceConfirmed 标记（LLM 加权依据）。
 * 来源：.docs/11-09/市场情报自动化Workflow需求.md §8 / 附录 C.1
 */
@Table({
  tableName: 'market_news',
  timestamps: true,
  indexes: [
    { fields: ['source', 'title', 'publishedAt'], unique: true, name: 'uk_news_source_title_published' },
    { fields: ['direction', 'publishedAt'], name: 'idx_news_dir_published' }
  ]
})
export default class MarketNews extends Model<MarketNewsAttributes> implements MarketNewsAttributes {
  @PrimaryKey
  @AutoIncrement
  @Column({ type: DataType.INTEGER, primaryKey: true, autoIncrement: true })
  declare id: number

  /** 方向 key；新闻可能同时服务多方向，取抓取轮的 directionKey */
  @Column({ type: DataType.STRING(32), allowNull: false })
  declare direction: string

  /** 数据源 key：cls | wallstreetcn | jin10 | sina | eastmoney */
  @Column({ type: DataType.STRING(32), allowNull: false })
  declare source: string

  /** 标题（超 255 截断，全文进 extra.rawTitle） */
  @Column({ type: DataType.STRING(255), allowNull: false })
  declare title: string

  @Column({ type: DataType.TEXT, allowNull: true })
  declare summary: string | null

  @Column({ type: DataType.STRING(512), allowNull: true })
  declare url: string | null

  /** 发布时间（源口径；部分源仅精确到日） */
  @Column({ type: DataType.DATE, allowNull: true })
  declare publishedAt: Date | null

  /** 跨源均报道标记（LLM 研判加权依据） */
  @Column({ type: DataType.BOOLEAN, allowNull: false, defaultValue: false })
  declare multiSourceConfirmed: boolean

  @Column({ type: DataType.JSON, allowNull: true })
  declare extra: any

  @Column({ type: DataType.DATE, allowNull: false, defaultValue: DataType.NOW })
  declare createdAt: Date

  @Column({ type: DataType.DATE, allowNull: false, defaultValue: DataType.NOW })
  declare updatedAt: Date
}
