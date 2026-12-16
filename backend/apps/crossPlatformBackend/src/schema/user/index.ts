import { Column, DataType, Default, IsEmail, Length, Table } from 'sequelize-typescript'
import BaseModel from '@/schema/baseModel'

@Table({
  tableName: 'user',
  paranoid: true, // 启用软删除
  indexes: [
    // githubId 唯一索引定义在表级（列级 unique 会在 sync({alter:true}) 下产生重复索引）
    { unique: true, fields: ['githubId'], name: 'uk_user_github_id' }
  ]
})
export default class User extends BaseModel {

  @Column({
    type: DataType.BIGINT,
    comment: '绑定的 GitHub 用户 id（未绑定 为 null）',
    allowNull: true
  })
  declare githubId: number | null

  @Column({
    type: DataType.STRING,
    comment: '绑定的 GitHub login 快照（仅展示用）',
    allowNull: true
  })
  declare githubLogin: string | null

  // 双轨字段 roleId/isAdmin 已移除（2026-11-19 §8.3 收敛，migration 2026-11-19-001）：
  // 用户-角色唯一真源 = user_roles 多对多表

  @Default(1)
  @Column({
    type: DataType.INTEGER,
    allowNull: false,
    comment: '状态：0-禁用 1-启用'
  })
  declare status: number

  @Length({
    min: 2,
    max: 32,
    msg: 'userName must between 2 to 32 characters'
  })
  @Column({
    type: DataType.STRING,
    comment: '用户名称'
  })
  declare userName: string
  @Column({
    type: DataType.STRING,
    comment: '密码'
  })
  declare password: string

  @Column({
    type: DataType.STRING,
    comment: '用户头像URL',
    allowNull: true
  })
  declare avatar: string

  @Column({
    type: DataType.STRING(11),
    comment: '手机号',
    allowNull: true,
    validate: {
      is: /^1[3-9]\d{9}$/i
    }
  })
  declare phoneNumber: string

  @IsEmail
  @Column({
    type: DataType.STRING,
    comment: '邮箱',
    allowNull: true
  })
  declare email: string

  @Default('保密')
  @Column({
    type: DataType.ENUM('男', '女', '保密'),
    comment: '性别',
  })
  declare gender: string
}