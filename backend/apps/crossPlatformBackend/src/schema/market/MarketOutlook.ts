import { Table, Column, DataType, Model, PrimaryKey, AutoIncrement } from 'sequelize-typescript'

export interface MarketOutlookAttributes {
  id: number
  tradeDate: string
  direction: string
  slot: string
  benchmarkSymbol: string
  runId: number | null
  action: string
  amountSuggestion: number | null
  conviction: string
  watchedFocus: any
  reasons: string | null
  newsRefs: any
  riskNotes: string | null
  actualChangePct: number | null
  hit: boolean | null
  createdAt: Date
  updatedAt: Date
}

/**
 * 研判表（市场情报自动化 Workflow）
 *
 * 唯一键 = tradeDate + direction + slot：slot 区分早晚双轮（am 盘前预测 / pm 复盘+次日展望），
 * 避免晚轮 upsert 覆盖早轮（评审必改 #1）。
 * 命中基准：科技=1.000688（科创50指数）｜国债&红利低波=2.H30269（红利低波指数）；
 * actual/hit 由独立回填 job（marketOutlookBackfill，每日 16:30）写入，am 行当日回填、pm 行次日回填展望命中。
 * watchedFocus：关注标的逐标的结论（symbol ∈ 订阅配置 watched 清单，service 层硬校验）。
 * 来源：.docs/11-09/市场情报自动化Workflow需求.md §8 / §10 / 附录 C.1
 */
@Table({
  tableName: 'market_outlook',
  timestamps: true,
  indexes: [
    { fields: ['tradeDate', 'direction', 'slot'], unique: true, name: 'uk_outlook_date_dir_slot' },
    { fields: ['direction', 'tradeDate'], name: 'idx_outlook_dir_date' }
  ]
})
export default class MarketOutlook extends Model<MarketOutlookAttributes> implements MarketOutlookAttributes {
  @PrimaryKey
  @AutoIncrement
  @Column({ type: DataType.INTEGER, primaryKey: true, autoIncrement: true })
  declare id: number

  @Column({ type: DataType.DATEONLY, allowNull: false })
  declare tradeDate: string

  /** 方向 key：tech | bond_dividend_lowvol */
  @Column({ type: DataType.STRING(32), allowNull: false })
  declare direction: string

  /** am（盘前预测）| pm（晚间复盘+次日展望） */
  @Column({ type: DataType.STRING(4), allowNull: false })
  declare slot: string

  /** 命中基准 secid（快照留存，防后续改配置丢历史口径） */
  @Column({ type: DataType.STRING(32), allowNull: false })
  declare benchmarkSymbol: string

  /** 关联 workflow_run（手动触发/回填 job 写入时可为空） */
  @Column({ type: DataType.INTEGER, allowNull: true })
  declare runId: number | null

  /** buy | hold | reduce | wait（service 层枚举硬校验） */
  @Column({ type: DataType.STRING(16), allowNull: false })
  declare action: string

  /** 建议金额（百元档 rounding + maxAmount clamp，默认上限 3000） */
  @Column({ type: DataType.INTEGER, allowNull: true })
  declare amountSuggestion: number | null

  /** strong | medium | weak */
  @Column({ type: DataType.STRING(16), allowNull: false })
  declare conviction: string

  /** 关注标的逐标的结论：[{ symbol, name, action, note }] */
  @Column({ type: DataType.JSON, allowNull: true })
  declare watchedFocus: any

  @Column({ type: DataType.TEXT, allowNull: true })
  declare reasons: string | null

  /** 引用新闻（标题数组，可溯源） */
  @Column({ type: DataType.JSON, allowNull: true })
  declare newsRefs: any

  /** 风险提示（含 clamp 留痕："建议幅度超限，已截断"） */
  @Column({ type: DataType.TEXT, allowNull: true })
  declare riskNotes: string | null

  /** 基准指数当日实际涨跌幅 %（回填 job 写入；pm 行=次日对展望的实际） */
  @Column({ type: DataType.DECIMAL(10, 4), allowNull: true })
  declare actualChangePct: number | null

  /** 命中标记：预测方向与基准实际涨跌同向=命中（回填 job 计算） */
  @Column({ type: DataType.BOOLEAN, allowNull: true })
  declare hit: boolean | null

  @Column({ type: DataType.DATE, allowNull: false, defaultValue: DataType.NOW })
  declare createdAt: Date

  @Column({ type: DataType.DATE, allowNull: false, defaultValue: DataType.NOW })
  declare updatedAt: Date
}
