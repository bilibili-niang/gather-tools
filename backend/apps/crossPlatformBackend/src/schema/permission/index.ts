import { Column, DataType, Default, Table } from 'sequelize-typescript'
import BaseModel from '@/schema/baseModel'

/**
 * 权限点模型（权限体系重建 2026-11-18，.docs/11-18/权限体系重建需求文档.md §4.1）
 *
 * 权限码单一真源：code 全局唯一，由后端启动收集（permMust 路由扫描）与
 * 前端 manifest 同步（v-auth/Auth 标注）自动 upsert，source=manual 为人工补充。
 * module 是纯分组概念（父级不入库授权，只存叶子到 role_permissions）。
 */
@Table({
  tableName: 'permissions',
  paranoid: false,
  comment: '权限点表',
  indexes: [
    { unique: true, fields: ['code'], name: 'permissions_code_unique' },
    { fields: ['module', 'type'], name: 'permissions_module_type_idx' }
  ]
})
export default class Permission extends BaseModel {
  @Column({
    type: DataType.STRING(100),
    allowNull: false,
    comment: '权限码，如 user:create'
  })
  declare code: string

  @Column({
    type: DataType.STRING(100),
    allowNull: false,
    comment: '显示名，如 创建用户'
  })
  declare name: string

  @Column({
    type: DataType.TINYINT,
    allowNull: false,
    comment: '类型：1-page 2-section 3-action 4-api'
  })
  declare type: number

  @Column({
    type: DataType.STRING(50),
    allowNull: false,
    comment: '域分组（权限码冒号前缀）'
  })
  declare module: string

  @Default(1)
  @Column({
    type: DataType.TINYINT,
    comment: '来源：1-auto（收集） 2-manual（手工补充）'
  })
  declare source: number

  @Default(1)
  @Column({
    type: DataType.TINYINT,
    comment: '状态：0-停用（树中隐藏，存量授权保留） 1-启用'
  })
  declare status: number

  @Default(0)
  @Column({
    type: DataType.INTEGER,
    comment: '同 module 内排序'
  })
  declare sortOrder: number

  @Column({
    type: DataType.STRING(255),
    comment: '备注（api 型存 method+path）'
  })
  declare remark: string | null
}

/** 权限点类型枚举（前后端口径一致，勿单侧修改） */
export const PERMISSION_TYPE = {
  PAGE: 1,
  SECTION: 2,
  ACTION: 3,
  API: 4
} as const

/** 权限点来源枚举 */
export const PERMISSION_SOURCE = {
  AUTO: 1,
  MANUAL: 2
} as const
