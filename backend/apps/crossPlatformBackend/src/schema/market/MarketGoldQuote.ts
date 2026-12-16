import { Table, Column, DataType, Model, PrimaryKey, AutoIncrement } from 'sequelize-typescript'

export interface MarketGoldQuoteAttributes {
  id: number
  sourceType: string
  sourceId: string
  productName: string | null
  latestPrice: number | null
  buyPrice: number | null
  sellPrice: number | null
  prevClose: number | null
  changeAmt: number | null
  changePct: number | null
  tradeDate: string
  pullTime: Date
  extra: any
  createdAt: Date
  updatedAt: Date
}

/**
 * 黄金行情快照表（黄金行情监听，.docs/11-12/黄金行情监听需求.md）
 *
 * sourceType = sgx（上金所品种，AU9999 等 21 个，东财 push2 承载）| bank（各行积存金，M2 接入）。
 * 唯一键 = sourceType + sourceId + tradeDate：同日重抓覆盖（幂等 upsert 根，MarketQuoteDaily 同模式）。
 * tradeDate 北京墙钟口径（§8.1）；价格 DECIMAL(12,2) 元/克，push2 原始值 ×0.01 归一后入库。
 * 上金所最新价落在 latestPrice；银行双边报价落 buyPrice/sellPrice（可空——部分行只公示单边）。
 */
@Table({
  tableName: 'market_gold_quote',
  timestamps: true,
  indexes: [
    { fields: ['sourceType', 'sourceId', 'tradeDate'], unique: true, name: 'uk_gold_source_date' },
    { fields: ['sourceType', 'tradeDate'], name: 'idx_gold_type_date' }
  ]
})
export default class MarketGoldQuote extends Model<MarketGoldQuoteAttributes> implements MarketGoldQuoteAttributes {
  @PrimaryKey
  @AutoIncrement
  @Column({ type: DataType.INTEGER, primaryKey: true, autoIncrement: true })
  declare id: number

  /** 源类型：sgx（上金所品种）| bank（银行积存金/金条） */
  @Column({ type: DataType.STRING(16), allowNull: false })
  declare sourceType: string

  /** 品种/银行标识：AU9999 | AU(T+D) | icbc | ccb … */
  @Column({ type: DataType.STRING(32), allowNull: false })
  declare sourceId: string

  /** 展示名：黄金9999 | 工行积存金 | 建行存金宝 … */
  @Column({ type: DataType.STRING(64), allowNull: true })
  declare productName: string | null

  /** 最新价（元/克，上金所口径；银行口径可空走双边价） */
  @Column({ type: DataType.DECIMAL(12, 2), allowNull: true })
  declare latestPrice: number | null

  /** 买入价（元/克，银行双边口径） */
  @Column({ type: DataType.DECIMAL(12, 2), allowNull: true })
  declare buyPrice: number | null

  /** 卖出价（元/克，银行双边口径） */
  @Column({ type: DataType.DECIMAL(12, 2), allowNull: true })
  declare sellPrice: number | null

  /** 昨收价（元/克，阈值判定基准） */
  @Column({ type: DataType.DECIMAL(12, 2), allowNull: true })
  declare prevClose: number | null

  /** 涨跌额（元/克） */
  @Column({ type: DataType.DECIMAL(12, 2), allowNull: true })
  declare changeAmt: number | null

  /** 涨跌幅 % */
  @Column({ type: DataType.DECIMAL(10, 4), allowNull: true })
  declare changePct: number | null

  /** 行情归属交易日（北京墙钟） */
  @Column({ type: DataType.DATEONLY, allowNull: false })
  declare tradeDate: string

  /** 抓取时刻（盘中多次抓取覆盖同日行，此列留最后抓取痕迹） */
  @Column({ type: DataType.DATE, allowNull: false, defaultValue: DataType.NOW })
  declare pullTime: Date

  /** 扩展字段（按源能力不强归一：板 Tail/涨停价/银行点差等） */
  @Column({ type: DataType.JSON, allowNull: true })
  declare extra: any

  @Column({ type: DataType.DATE, allowNull: false, defaultValue: DataType.NOW })
  declare createdAt: Date

  /** 幂等 upsert 痕迹（同键重写时刷新） */
  @Column({ type: DataType.DATE, allowNull: false, defaultValue: DataType.NOW })
  declare updatedAt: Date
}
