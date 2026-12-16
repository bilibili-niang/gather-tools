import { Table, Column, DataType, Model, PrimaryKey, AutoIncrement } from 'sequelize-typescript'

export interface MarketGoldQuoteIntradayAttributes {
  id: number
  sourceType: string
  sourceId: string
  productName: string | null
  granularity: string
  barTime: Date
  open: number | null
  high: number | null
  low: number | null
  close: number | null
  volume: number | null
  amount: number | null
  createdAt: Date
  updatedAt: Date
}

/**
 * 黄金盘中细粒度行情表（黄金盘中细粒度行情，.docs/11-18/黄金盘中细粒度行情需求.md）
 *
 * 数据源 = 东财 push2his K 线（secid=118.<sourceId>，klt=60 小时线 / klt=1 分钟线），
 * 每轮 pullAndSave 顺带整根拉取 upsert——K 线自带 OHLC + 成交量，优于单点快照盲采。
 * uk = sourceType + sourceId + granularity + barTime：同根 bar 重复抓取覆盖（幂等 upsert 根）。
 * barTime = K 线起点，北京墙钟（§8.1 时区铁律，禁止 UTC 换算）。
 * 分钟线源端仅保留约 2 天、小时线约 13 天，长期历史靠轮询持续累积；
 * 分钟线按 cron_config `gold_intraday_retention_days`（默认 90 天）滚动清理，小时线长期保留。
 */
@Table({
  tableName: 'market_gold_quote_intraday',
  timestamps: true,
  indexes: [
    { fields: ['sourceType', 'sourceId', 'granularity', 'barTime'], unique: true, name: 'uk_gold_intraday' },
    { fields: ['granularity', 'barTime'], name: 'idx_gold_intraday_time' }
  ]
})
export default class MarketGoldQuoteIntraday extends Model<MarketGoldQuoteIntradayAttributes> implements MarketGoldQuoteIntradayAttributes {
  @PrimaryKey
  @AutoIncrement
  @Column({ type: DataType.INTEGER, primaryKey: true, autoIncrement: true })
  declare id: number

  /** 源类型：sgx（上金所品种，K 线仅覆盖此类）| bank（预留，M2 接入后复用） */
  @Column({ type: DataType.STRING(16), allowNull: false })
  declare sourceType: string

  /** 品种标识：AU9999 | AUTD … */
  @Column({ type: DataType.STRING(32), allowNull: false })
  declare sourceId: string

  /** 展示名：黄金9999（随日级快照同步） */
  @Column({ type: DataType.STRING(64), allowNull: true })
  declare productName: string | null

  /** 粒度：hour（klt=60）| minute（klt=1） */
  @Column({ type: DataType.STRING(8), allowNull: false })
  declare granularity: string

  /** K 线起点（北京墙钟） */
  @Column({ type: DataType.DATE, allowNull: false })
  declare barTime: Date

  /** 开盘价（元/克） */
  @Column({ type: DataType.DECIMAL(12, 2), allowNull: true })
  declare open: number | null

  /** 最高价（元/克） */
  @Column({ type: DataType.DECIMAL(12, 2), allowNull: true })
  declare high: number | null

  /** 最低价（元/克） */
  @Column({ type: DataType.DECIMAL(12, 2), allowNull: true })
  declare low: number | null

  /** 收盘价（元/克，走势消费） */
  @Column({ type: DataType.DECIMAL(12, 2), allowNull: true })
  declare close: number | null

  /** 成交量（源口径原样） */
  @Column({ type: DataType.DECIMAL(18, 2), allowNull: true })
  declare volume: number | null

  /** 成交额（元） */
  @Column({ type: DataType.DECIMAL(18, 2), allowNull: true })
  declare amount: number | null

  @Column({ type: DataType.DATE, allowNull: false, defaultValue: DataType.NOW })
  declare createdAt: Date

  /** 幂等 upsert 痕迹（同根 bar 重写时刷新） */
  @Column({ type: DataType.DATE, allowNull: false, defaultValue: DataType.NOW })
  declare updatedAt: Date
}
