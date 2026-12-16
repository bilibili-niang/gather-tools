import { Column, DataType, ForeignKey, Table } from 'sequelize-typescript'
import BaseModel from '@/schema/baseModel'
import Role from '@/schema/role'
import Permission from '@/schema/permission'

/**
 * 角色-权限关联模型（权限体系重建 2026-11-18，需求文档 §4.1）
 *
 * 只存叶子权限点（module/type 分组父级不入库）；物理删除，与 user_roles 一致。
 * 唯一联合索引 (roleId, permissionId) 防重复授权。
 */
@Table({
  tableName: 'role_permissions',
  paranoid: false,
  comment: '角色权限关联表',
  indexes: [
    { unique: true, fields: ['roleId', 'permissionId'], name: 'role_permissions_role_perm_unique' }
  ]
})
export default class RolePermission extends BaseModel {
  @ForeignKey(() => Role)
  @Column({
    type: DataType.STRING(36),
    allowNull: false,
    comment: '角色ID'
  })
  declare roleId: string

  @ForeignKey(() => Permission)
  @Column({
    type: DataType.STRING(36),
    allowNull: false,
    comment: '权限点ID'
  })
  declare permissionId: string
}
