/**
 * QuizQuestionBank - AI 答题题库（2026-10-28 题库化改造）
 * 题目离线预生成入库（.temp/quiz-bank-seed 种子脚本），start 按主题随机抽题——出题零 LLM 消耗。
 * 分析仍走 LLM（analyze 时题目+用户选择传 AI）。
 */
import { Column, CreatedAt, DataType, Model, Table, UpdatedAt } from 'sequelize-typescript'
import { v4 as uuidv4 } from 'uuid'

@Table({
  tableName: 'quiz_question_bank',
  timestamps: true,
  indexes: [
    { fields: ['theme'], name: 'idx_quiz_bank_theme' },
    { fields: ['theme', 'enabled'], name: 'idx_quiz_bank_theme_enabled' }
  ]
})
export default class QuizQuestionBank extends Model<QuizQuestionBank> {
  @Column({
    type: DataType.CHAR(32),
    primaryKey: true,
    allowNull: false,
    defaultValue: () => uuidv4().replace(/-/g, '')
  })
  declare id: string

  /** 主题 key：persona / character / love（与 AiQuiz.theme 同枚举） */
  @Column({ type: DataType.STRING(32), allowNull: false })
  declare theme: string

  /** 题干（四选一情境题） */
  @Column({ type: DataType.TEXT, allowNull: false })
  declare question: string

  /** 选项数组 JSON：["A文本","B文本","C文本","D文本"] */
  @Column({ type: DataType.JSON, allowNull: false })
  declare optionsJson: string[]

  /** 启用（下线劣质题目用，抽题只取 enabled） */
  @Column({ type: DataType.BOOLEAN, allowNull: false, defaultValue: true })
  declare enabled: boolean

  @CreatedAt
  declare createdAt: Date

  @UpdatedAt
  declare updatedAt: Date
}
