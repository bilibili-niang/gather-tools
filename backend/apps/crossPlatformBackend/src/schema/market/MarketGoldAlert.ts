import { Table, Column, DataType, Model, PrimaryKey, AutoIncrement } from 'sequelize-typescript'

export interface MarketGoldAlertAttributes {
  id: number
  sourceType: string
  sourceId: string
  productName: string | null
  tradeDate: string
  prevPrice: number | null
  currPrice: number | null
  changeAmt: number | null
  changePct: number | null
  direction: string
  thresholdAmt: number | null
  thresholdPct: number | null
  notified: boolean
  notifiedAt: Date | null
  createdAt: Date
  updatedAt: Date
}

/**
 * 黄金价格阈值异动记录表（黄金行情监听，.docs/11-12/黄金行情监听需求.md）
 *
 * goldPull 抓取后与上一交易日快照比对，超 cron_config `gold_alert_threshold` 即落一行；
 * M3 邮件发送后回写 notified/notifiedAt（同 sourceId+tradeDate 幂等防重复推送由查询侧判定）。
 */
@Table({
  tableName: 'market_gold_alert',
  timestamps: true,
  indexes: [
    { fields: ['sourceId', 'tradeDate'], name: 'idx_gold_alert_source_date' },
    { fields: ['notified', 'createdAt'], name: 'idx_gold_alert_notified' }
  ]
})
export default class MarketGoldAlert extends Model<MarketGoldAlertAttributes> implements MarketGoldAlertAttributes {
  @PrimaryKey
  @AutoIncrement
  @Column({ type: DataType.INTEGER, primaryKey: true, autoIncrement: true })
  declare id: number

  @Column({ type: DataType.STRING(16), allowNull: false })
  declare sourceType: string

  /** 品种/银行标识（同 market_gold_quote.sourceId） */
  @Column({ type: DataType.STRING(32), allowNull: false })
  declare sourceId: string

  @Column({ type: DataType.STRING(64), allowNull: true })
  declare productName: string | null

  @Column({ type: DataType.DATEONLY, allowNull: false })
  declare tradeDate: string

  @Column({ type: DataType.DECIMAL(12, 2), allowNull: true })
  declare prevPrice: number | null

  @Column({ type: DataType.DECIMAL(12, 2), allowNull: true })
  declare currPrice: number | null

  @Column({ type: DataType.DECIMAL(12, 2), allowNull: true })
  declare changeAmt: number | null

  @Column({ type: DataType.DECIMAL(10, 4), allowNull: true })
  declare changePct: number | null

  /** up | down */
  @Column({ type: DataType.STRING(8), allowNull: false })
  declare direction: string

  /** 触发时的阈值快照（元/克） */
  @Column({ type: DataType.DECIMAL(12, 2), allowNull: true })
  declare thresholdAmt: number | null

  /** 触发时的阈值快照（%） */
  @Column({ type: DataType.DECIMAL(10, 4), allowNull: true })
  declare thresholdPct: number | null

  /** M3 邮件是否已推（落库即 true 的语义是「本轮已处理」，邮件侧失败置 false 供重推） */
  @Column({ type: DataType.BOOLEAN, allowNull: false, defaultValue: false })
  declare notified: boolean

  @Column({ type: DataType.DATE, allowNull: true })
  declare notifiedAt: Date | null

  @Column({ type: DataType.DATE, allowNull: false, defaultValue: DataType.NOW })
  declare createdAt: Date

  @Column({ type: DataType.DATE, allowNull: false, defaultValue: DataType.NOW })
  declare updatedAt: Date
}
