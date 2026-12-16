import { Table, Column, DataType, Model, PrimaryKey, AutoIncrement } from 'sequelize-typescript'

export interface MarketEventImpactAttributes {
  id: number
  tradeDate: string
  analyzedAt: Date
  impact: string
  direction: string
  targets: unknown
  events: unknown
  targetsSnapshot: unknown
  /** T+1 交易日标的涨跌 [{ symbol, name, changePct }]（后验追踪，2026-11-11 B1） */
  followT1: unknown
  /** T+3 交易日标的涨跌（同上） */
  followT3: unknown
  /** T+5 交易日标的涨跌（同上） */
  followT5: unknown
  /** 后验回填时间戳（幂等键：非 null 表示该行已进过回填流程） */
  followFilledAt: Date | null
  analysis: string
  sourceRunId: number | null
  createdAt: Date
  updatedAt: Date
}

/**
 * 事件影响记录表（2026-11-10 盘中事件关联分析需求）
 *
 * 一行 = LLM 一组影响判定（impacts 数组的一项）。盘中事件分析节点每轮写入，
 * 管理后台「事件时间轴」页按 analyzedAt 倒序展示，列出关联板块/标的与当日涨跌快照。
 * targets 为 LLM 原文（板块名或标的代码混排）；targetsSnapshot 为落库时从当日行情
 * 提取的具体标的涨跌（仅能提取 targets 文本中出现的 6 位代码）。
 * 来源：.docs/11-09/市场情报自动化Workflow需求.md §4 的延伸（事件↔波动关联）。
 */
@Table({
  tableName: 'market_event_impact',
  timestamps: true,
  indexes: [
    { fields: ['tradeDate', 'analyzedAt'], name: 'idx_event_date_analyzed' },
    { fields: ['impact'], name: 'idx_event_impact' }
  ]
})
export default class MarketEventImpact extends Model<MarketEventImpactAttributes> implements MarketEventImpactAttributes {
  @PrimaryKey
  @AutoIncrement
  @Column({ type: DataType.INTEGER, primaryKey: true, autoIncrement: true })
  declare id: number

  /** 交易日（分析时点所在交易日，与行情快照同口径） */
  @Column({ type: DataType.DATEONLY, allowNull: false })
  declare tradeDate: string

  /** 分析时点（时间轴排序键，北京墙钟） */
  @Column({ type: DataType.DATE, allowNull: false })
  declare analyzedAt: Date

  /** 影响级别：high | medium | low */
  @Column({ type: DataType.STRING(16), allowNull: false })
  declare impact: string

  /** 利好 | 利空 | 中性（LLM 判定原文）——prompt 要求三值但 LLM 偶发自由文本，16 字已实测顶格，放宽 64（2026-11-13 迁移 003） */
  @Column({ type: DataType.STRING(64), allowNull: false })
  declare direction: string

  /** 关联板块/标的（LLM 原文数组） */
  @Column({ type: DataType.JSON, allowNull: true })
  declare targets: unknown

  /** 事件标题数组 */
  @Column({ type: DataType.JSON, allowNull: true })
  declare events: unknown

  /** 关联标的当日涨跌快照 [{ symbol, name, changePct }]（能从 targets 文本提取的 6 位代码） */
  @Column({ type: DataType.JSON, allowNull: true })
  declare targetsSnapshot: unknown

  @Column({ type: DataType.JSON, allowNull: true })
  declare followT1: unknown

  @Column({ type: DataType.JSON, allowNull: true })
  declare followT3: unknown

  @Column({ type: DataType.JSON, allowNull: true })
  declare followT5: unknown

  @Column({ type: DataType.DATE, allowNull: true })
  declare followFilledAt: Date | null

  /** LLM 一句话分析 */
  @Column({ type: DataType.TEXT, allowNull: true })
  declare analysis: string | null

  /** 判定 prompt 版本（marketPromptContext.PROMPT_VERSION，升级必须 bump；命中率按版本对比） */
  @Column({ type: DataType.STRING(16), allowNull: true })
  declare promptVersion: string | null

  /** 幅度命中分档（T2-10，T+1 回填时计算）：strong≥1% / normal≥0.3% / weak 同向<0.3% / miss 反向 / flat 基准无涨跌 */
  @Column({ type: DataType.STRING(8), allowNull: true })
  declare hitLevel: string | null

  @Column({ type: DataType.INTEGER, allowNull: true })
  declare sourceRunId: number | null

  @Column({ type: DataType.DATE, allowNull: false, defaultValue: DataType.NOW })
  declare createdAt: Date

  @Column({ type: DataType.DATE, allowNull: false, defaultValue: DataType.NOW })
  declare updatedAt: Date
}
