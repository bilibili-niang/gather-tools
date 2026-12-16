import {
  Column,
  DataType,
  Default,
  PrimaryKey,
  Table,
  AutoIncrement,
  Index
} from 'sequelize-typescript'
import { Model } from 'sequelize-typescript'

/**
 * 触发类型枚举
 */
export type SeoTriggerType = 'cron' | 'manual' | 'content_change'

/**
 * 搜索引擎枚举
 */
export type SeoEngine = 'bing' | 'indexnow' | 'yandex' | 'google_sitemap' | 'baidu'

/**
 * SEO 推送日志表
 * 记录每一次搜索引擎推送的结果
 * 注意：本表不继承 BaseModel（BaseModel 用 UUID），按需求文档 §7 使用 BIGINT 自增 id
 */
@Table({
  tableName: 'seo_push_log',
  timestamps: false,
  indexes: [
    { fields: ['engine', 'createdAt'] },
    { fields: ['triggerType', 'createdAt'] }
  ]
})
export default class SeoPushLog extends Model {
  @PrimaryKey
  @AutoIncrement
  @Column({
    type: DataType.BIGINT,
    comment: '主键 ID'
  })
  declare id: number

  @Column({
    type: DataType.ENUM('cron', 'manual', 'content_change'),
    allowNull: false,
    comment: '触发类型：定时/手动/内容变更'
  })
  declare triggerType: SeoTriggerType

  @Column({
    type: DataType.ENUM('bing', 'indexnow', 'yandex', 'google_sitemap', 'baidu'),
    allowNull: false,
    comment: '推送引擎'
  })
  declare engine: SeoEngine

  @Default(0)
  @Column({
    type: DataType.INTEGER,
    allowNull: false,
    comment: '本次推送 URL 总数'
  })
  declare urlCount: number

  @Default(0)
  @Column({
    type: DataType.INTEGER,
    allowNull: false,
    comment: '成功数'
  })
  declare successCount: number

  @Default(0)
  @Column({
    type: DataType.INTEGER,
    allowNull: false,
    comment: '失败数'
  })
  declare failCount: number

  @Column({
    type: DataType.TEXT,
    allowNull: false,
    comment: '推送的 URL 列表（JSON 字符串，最多 100 条）'
  })
  declare urlList: string

  @Column({
    type: DataType.TEXT,
    allowNull: true,
    comment: '失败时的错误信息（多条用 \\n 分隔）'
  })
  declare errorMsg: string | null

  @Default(0)
  @Column({
    type: DataType.INTEGER,
    allowNull: false,
    comment: '本次推送耗时（毫秒）'
  })
  declare durationMs: number

  @Index
  @Default(() => new Date())
  @Column({
    type: DataType.DATE,
    allowNull: false,
    comment: '创建时间'
  })
  declare createdAt: Date
}
