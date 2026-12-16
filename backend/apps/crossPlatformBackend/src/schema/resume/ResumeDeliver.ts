import { Column, DataType, Index, Table } from 'sequelize-typescript'
import BaseModel from '@/schema/baseModel'

/**
 * 投递记录（2026-11-12 扩展⑧投递追踪）
 *
 * 一条记录 = 一份简历投给一家公司的一个岗位；简历被删后记录保留（resumeId 悬挂，
 * 列表显示「已删除简历」，见总需求 §8 边界）。
 */
@Table({
  tableName: 'resume_deliver',
  paranoid: true,
  indexes: [
    { name: 'idx_deliver_resume', fields: ['resumeId'] },
    { name: 'idx_deliver_user', fields: ['userId'] }
  ]
})
export default class ResumeDeliver extends BaseModel {
  @Index({ name: 'idx_deliver_resume' })
  @Column({
    type: DataType.CHAR(36),
    allowNull: false,
    comment: '关联简历 id (简历删除后悬挂保留)'
  })
  declare resumeId: string

  @Index({ name: 'idx_deliver_user' })
  @Column({
    type: DataType.STRING,
    allowNull: false,
    comment: '归属用户 id (一律取 JWT)'
  })
  declare userId: string

  @Column({
    type: DataType.STRING,
    allowNull: false,
    comment: '公司名称'
  })
  declare company: string

  @Column({
    type: DataType.STRING,
    allowNull: true,
    comment: '岗位名称'
  })
  declare position: string

  @Column({
    type: DataType.TINYINT,
    allowNull: false,
    defaultValue: 0,
    comment: '状态: 0投递中 1已查看 2约面 3已拒 4offer'
  })
  declare status: number

  @Column({
    type: DataType.JSON,
    allowNull: true,
    comment: '时间线 [{at, action}]'
  })
  declare timeline: Array<{ at: string; action: string }>
}
