/**
 * AiQuiz - AI 个性/人物分析答题会话（2026-10-27 工具箱首个 AI 工具）
 * 需求：.docs/10-27/AI个性人物分析出题答题功能需求.md
 *
 * 生命周期：questioning（逐题生成中）→ answered（答完待分析）→ analyzed（已出结果）/ failed（分析失败）
 * 匿名可玩：ownerToken（32 位随机 hex）作归属凭证，防会话遍历。
 */
import { Column, CreatedAt, DataType, Model, Table, UpdatedAt } from 'sequelize-typescript'
import { v4 as uuidv4 } from 'uuid'

@Table({
  tableName: 'ai_quiz',
  timestamps: true,
  indexes: [
    { fields: ['createdAt'], name: 'idx_ai_quiz_created' },
    { fields: ['theme', 'status'], name: 'idx_ai_quiz_theme_status' }
  ]
})
export default class AiQuiz extends Model<AiQuiz> {
  @Column({
    type: DataType.CHAR(32),
    primaryKey: true,
    allowNull: false,
    defaultValue: () => uuidv4().replace(/-/g, '')
  })
  declare id: string

  /** 主题 key：persona（性格分析）/ character（人物人格分析）/ love（恋爱人格） */
  @Column({ type: DataType.STRING(32), allowNull: false })
  declare theme: string

  /** 可选昵称（结果页称呼用，可空） */
  @Column({ type: DataType.STRING(32), allowNull: true })
  declare nickname: string | null

  /** 匿名归属令牌（创建时下发，后续操作请求头 x-quiz-token 携带） */
  @Column({ type: DataType.CHAR(32), allowNull: false })
  declare ownerToken: string

  /** questioning / answered / analyzed / failed */
  @Column({ type: DataType.STRING(16), allowNull: false, defaultValue: 'questioning' })
  declare status: string

  /** 题目总数（当前固定 10） */
  @Column({ type: DataType.INTEGER, allowNull: false, defaultValue: 10 })
  declare questionCount: number

  /** 已生成题目 [{index,question,options:[4]}] */
  @Column({ type: DataType.JSON, allowNull: true })
  declare questionsJson: Array<{ index: number; question: string; options: string[] }> | null

  /** 已提交答案 [{index,choice(0~3),text}] */
  @Column({ type: DataType.JSON, allowNull: true })
  declare answersJson: Array<{ index: number; choice: number; text: string }> | null

  /** 分析结果 {title,dimensions:[{name,score,comment}],summary} */
  @Column({ type: DataType.JSON, allowNull: true })
  declare analysis: { title: string; dimensions: Array<{ name: string; score: number; comment: string }>; summary: string } | null

  /** 出题+分析实际使用的 LLM 通道标识（llmClient 适配器 id） */
  @Column({ type: DataType.STRING(16), allowNull: true })
  declare llmProvider: string | null

  /** start→analyze 总耗时毫秒 */
  @Column({ type: DataType.INTEGER, allowNull: true })
  declare durationMs: number | null

  @CreatedAt
  declare createdAt: Date

  @UpdatedAt
  declare updatedAt: Date
}
