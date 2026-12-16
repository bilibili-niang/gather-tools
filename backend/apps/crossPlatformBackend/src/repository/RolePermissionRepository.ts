import { WhereOptions, Transaction } from 'sequelize'
import RolePermission from '@/schema/rolePermission'
import { BaseRepository } from './BaseRepository'

/**
 * 角色-权限关联 Repository（权限体系重建 2026-11-18）
 * 只存叶子权限点；授权保存为事务内全量替换，物理删除。
 */
export class RolePermissionRepository extends BaseRepository<RolePermission> {
  constructor() {
    super(RolePermission)
  }

  /** 角色已授权的 permissionId 集合 */
  async findPermissionIdsByRoleId(roleId: string): Promise<string[]> {
    const rows = await this.model.findAll({
      where: { roleId } as WhereOptions,
      attributes: ['permissionId']
    })
    return rows.map(r => r.permissionId)
  }

  /** 多角色的授权并集（用户权限聚合用：一次查 in (roleIds)） */
  async findPermissionIdsByRoleIds(roleIds: string[]): Promise<string[]> {
    if (roleIds.length === 0) return []
    const rows = await this.model.findAll({
      where: { roleId: roleIds } as WhereOptions,
      attributes: ['permissionId']
    })
    return Array.from(new Set(rows.map(r => r.permissionId)))
  }

  /** 角色授权全量替换（调用方包事务） */
  async replaceByRole(
    roleId: string,
    permissionIds: string[],
    options?: { transaction?: Transaction }
  ): Promise<void> {
    const t = options?.transaction
    await this.model.destroy({ where: { roleId } as WhereOptions, transaction: t })
    if (permissionIds.length > 0) {
      await this.model.bulkCreate(
        permissionIds.map(pid => ({ roleId, permissionId: pid })) as any[],
        { transaction: t }
      )
    }
  }
}

export const rolePermissionRepository = new RolePermissionRepository()
