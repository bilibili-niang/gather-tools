import { Table, Column, DataType, Model, PrimaryKey, AutoIncrement } from 'sequelize-typescript'

export interface MarketQuoteDailyAttributes {
  id: number
  tradeDate: string
  direction: string
  symbol: string
  symbolName: string | null
  source: string
  open: number | null
  high: number | null
  low: number | null
  close: number | null
  prevClose: number | null
  changePct: number | null
  volume: number | null
  turnover: number | null
  extra: any
  createdAt: Date
  updatedAt: Date
}

/**
 * 行情日快照表（市场情报自动化 Workflow）
 *
 * 唯一键 = tradeDate + direction + symbol + source：幂等 upsert 的根（同日重跑不产重复行）。
 * tradeDate 以数据源返回的实际交易日为准（早 9 点抓到的是上一交易日收盘，必须归位）。
 * 单源失败只写成功源（sourceStatus 降级，见需求 §5/§11）。
 * DECIMAL 列 mysql2 返回字符串，服务层出口统一 Number() 归一。
 * 来源：.docs/11-09/市场情报自动化Workflow需求.md §8 / 附录 C.1
 */
@Table({
  tableName: 'market_quote_daily',
  timestamps: true,
  indexes: [
    { fields: ['tradeDate', 'direction', 'symbol', 'source'], unique: true, name: 'uk_quote_date_dir_symbol_source' },
    { fields: ['direction', 'tradeDate'], name: 'idx_quote_dir_date' }
  ]
})
export default class MarketQuoteDaily extends Model<MarketQuoteDailyAttributes> implements MarketQuoteDailyAttributes {
  @PrimaryKey
  @AutoIncrement
  @Column({ type: DataType.INTEGER, primaryKey: true, autoIncrement: true })
  declare id: number

  /** 实际交易日（数据源口径，非抓取日期） */
  @Column({ type: DataType.DATEONLY, allowNull: false })
  declare tradeDate: string

  /** 方向 key：tech | bond_dividend_lowvol（订阅配置驱动，可扩展） */
  @Column({ type: DataType.STRING(32), allowNull: false })
  declare direction: string

  /** 标的代码（ETF/指数/利率 secid 形态随源） */
  @Column({ type: DataType.STRING(32), allowNull: false })
  declare symbol: string

  /** 展示名（如 科创50ETF华夏 / 中国10年期国债） */
  @Column({ type: DataType.STRING(64), allowNull: true })
  declare symbolName: string | null

  /** 数据源 key：eastmoney | tencent | sina | fund */
  @Column({ type: DataType.STRING(32), allowNull: false })
  declare source: string

  @Column({ type: DataType.DECIMAL(18, 4), allowNull: true })
  declare open: number | null

  @Column({ type: DataType.DECIMAL(18, 4), allowNull: true })
  declare high: number | null

  @Column({ type: DataType.DECIMAL(18, 4), allowNull: true })
  declare low: number | null

  @Column({ type: DataType.DECIMAL(18, 4), allowNull: true })
  declare close: number | null

  @Column({ type: DataType.DECIMAL(18, 4), allowNull: true })
  declare prevClose: number | null

  /** 涨跌幅 %（红涨绿跌展示口径） */
  @Column({ type: DataType.DECIMAL(10, 4), allowNull: true })
  declare changePct: number | null

  @Column({ type: DataType.BIGINT, allowNull: true })
  declare volume: number | null

  @Column({ type: DataType.DECIMAL(20, 4), allowNull: true })
  declare turnover: number | null

  /** 扩展字段（按源能力不强归一：估值/净值/久期等） */
  @Column({ type: DataType.JSON, allowNull: true })
  declare extra: any

  @Column({ type: DataType.DATE, allowNull: false, defaultValue: DataType.NOW })
  declare createdAt: Date

  /** 幂等 upsert 痕迹（同键重写时刷新） */
  @Column({ type: DataType.DATE, allowNull: false, defaultValue: DataType.NOW })
  declare updatedAt: Date
}
