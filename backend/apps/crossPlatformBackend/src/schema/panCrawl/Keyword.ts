/**
 * 网盘爬取关键词表
 *
 * 用于：
 * 1. 关键词去重（冷却机制）
 * 2. 效果统计（成功率、链接数）
 * 3. 状态管理（禁用/启用）
 * 4. 优先级控制（手动干预）
 *
 * 注意：字段必须用 declare 声明（非 `!:`），否则 ES2022 类字段会遮蔽
 * Sequelize 的 getter/setter，导致 create 后实例上读不到值（实测 id = undefined）
 */

import { Table, Column, DataType, Model, PrimaryKey, Default, AllowNull } from 'sequelize-typescript'
import { v4 as uuidv4 } from 'uuid'

export interface KeywordAttributes {
  id: string
  keyword: string
  normalizedKeyword: string
  keywordHash: string
  source: string
  sourceDetail: string | null
  lastUsedAt: Date | null
  lastTaskId: string | null
  usedCount: number
  searchCount: number
  successCount: number
  linkCount: number
  importCount: number
  status: string
  disabledReason: string | null
  disabledAt: Date | null
  category: string | null
  tags: string[] | null
  priority: number
  metadata: Record<string, any> | null
  createdAt?: Date
  updatedAt?: Date
  deletedAt?: Date | null
}

@Table({
  tableName: 'pan_crawl_keyword',
  paranoid: true,
  timestamps: true,
  indexes: [
    { fields: ['normalizedKeyword'], name: 'idx_keyword_normalized' },
    { fields: ['keywordHash'], name: 'idx_keyword_hash' },
    { fields: ['source'], name: 'idx_keyword_source' },
    { fields: ['status'], name: 'idx_keyword_status' },
    { fields: ['lastUsedAt'], name: 'idx_keyword_lastUsedAt' },
    { fields: ['priority'], name: 'idx_keyword_priority' }
  ]
})
export default class Keyword extends Model<KeywordAttributes> implements KeywordAttributes {
  @PrimaryKey
  @Column({
    type: DataType.STRING(36),
    primaryKey: true,
    allowNull: false,
    defaultValue: () => uuidv4()
  })
  declare id: string

  /** 关键词原文 */
  @AllowNull(false)
  @Column(DataType.STRING(100))
  declare keyword: string

  /** 规范化关键词（去空格/小写） */
  @AllowNull(false)
  @Column(DataType.STRING(100))
  declare normalizedKeyword: string

  /** 关键词 hash（去重查找键） */
  @AllowNull(false)
  @Column(DataType.STRING(64))
  declare keywordHash: string

  /** 来源：library/douban/maoyan/manual/auto */
  @AllowNull(false)
  @Column(DataType.STRING(20))
  declare source: string

  /** 来源详情：douban_热门/maoyan_hot/library_港片 等 */
  @Column(DataType.STRING(50))
  declare sourceDetail: string | null

  /** 最后使用时间（冷却去重依据） */
  @Column(DataType.DATE)
  declare lastUsedAt: Date | null

  /** 最后使用的任务 ID */
  @Column(DataType.STRING(36))
  declare lastTaskId: string | null

  /** 使用次数 */
  @Default(0)
  @Column(DataType.INTEGER)
  declare usedCount: number

  /** 搜索次数 */
  @Default(0)
  @Column(DataType.INTEGER)
  declare searchCount: number

  /** 成功次数（搜索流程无异常） */
  @Default(0)
  @Column(DataType.INTEGER)
  declare successCount: number

  /** 提取链接总数 */
  @Default(0)
  @Column(DataType.INTEGER)
  declare linkCount: number

  /** 导入资源总数 */
  @Default(0)
  @Column(DataType.INTEGER)
  declare importCount: number

  /** 状态：active/disabled/blacklist */
  @Default('active')
  @Column(DataType.STRING(20))
  declare status: string

  /** 禁用原因 */
  @Column(DataType.STRING(200))
  declare disabledReason: string | null

  /** 禁用时间 */
  @Column(DataType.DATE)
  declare disabledAt: Date | null

  /** 分类：movie/tv/variety/anime */
  @Column(DataType.STRING(50))
  declare category: string | null

  /** 标签：["动作","科幻","2024"] */
  @Column(DataType.JSON)
  declare tags: string[] | null

  /** 优先级（数值越高越优先） */
  @Default(0)
  @Column(DataType.INTEGER)
  declare priority: number

  /** 扩展元数据（豆瓣ID/TMDB ID等） */
  @Column(DataType.JSON)
  declare metadata: Record<string, any> | null
}
