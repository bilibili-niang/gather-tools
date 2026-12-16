import { Column, DataType, Table } from 'sequelize-typescript'
import BaseModel from '@/schema/baseModel'

@Table({
  tableName: 'resume',
  paranoid: true
})

export default class Resume extends BaseModel {
  @Column({
    type: DataType.TEXT,
    allowNull: true,
    comment: '简历的数据'
  })
  declare data: string

  @Column({
    type: DataType.TEXT,
    allowNull: true,
    comment: '简历的图片 (URL 或缩略图 dataUrl, 2026-11-12 由 varchar(255) 升级 TEXT 以容纳缩略图)'
  })
  declare img: string

  @Column({
    type: DataType.STRING,
    allowNull: true,
    comment: '简历的标题'
  })
  declare title: string

  @Column({
    type: DataType.STRING,
    allowNull: false,
    comment: '用户id'
  })
  declare userId: string

  @Column({
    type: DataType.TINYINT,
    allowNull: false,
    defaultValue: 0,
    comment: '是否公开：1公开 0私密'
  })
  declare isPublic: number

  @Column({
    type: DataType.INTEGER,
    allowNull: false,
    defaultValue: 0,
    comment: '公开页浏览量 (2026-11-12 ①公开分享)'
  })
  declare viewCount: number

  @Column({
    type: DataType.STRING(8),
    allowNull: false,
    defaultValue: 'zh',
    comment: '简历语言: zh/en (2026-11-12 ⑨多语言)'
  })
  declare lang: string
}