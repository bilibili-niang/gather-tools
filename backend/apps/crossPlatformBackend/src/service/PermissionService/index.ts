import { roleRepository } from '@/repository/RoleRepository'
import { userRoleRepository } from '@/repository/UserRoleRepository'
import { permissionRepository } from '@/repository/PermissionRepository'
import { rolePermissionRepository } from '@/repository/RolePermissionRepository'
import Role from '@/schema/role'
import sequelize from '@/config/db'
import { debug } from '@/config/log4j'
import type { PaginationResult } from '@/types/common'
import type {
  CreateRoleData,
  UpdateRoleData,
  PermissionLeaf,
  PermissionModuleNode,
  FrontendPermissionManifest
} from './types'

/**
 * 角色服务（角色制权限模型 2026-09 重构；权限码体系 2026-11-18 重建）
 *
 * 双轨共存（渐进切换，.docs/11-18/权限体系重建需求文档.md §5.3/§5.5）：
 *   - 角色判定（getUserRoleNames / hasRole / roleMust('admin')）——存量口径不动
 *   - 权限码判定（isSuperAdmin / getUserPermissionCodes / permMust）——新体系，
 *     用户权限 = Σ(所有启用角色).RolePermission 并集（code 且 status=1），
 *     进程内 TTL 缓存，授权/权限点变更时全清
 */
export class RoleService {
  /** 用户权限码缓存（进程内；权限数据量小，写操作全清 + TTL 60s 兜底） */
  private permCache = new Map<string, { codes: string[]; expire: number }>()
  private static readonly PERM_TTL_MS = 60_000
  /**
   * 获取用户角色名列表（roleMust / WS 鉴权 / 登录返回共用）
   */
  async getUserRoleNames(userId: string): Promise<string[]> {
    const userRoles = await userRoleRepository.findByUserId(userId)
    if (userRoles.length === 0) return []
    const roleIds = userRoles.map(ur => ur.roleId)
    const roles = await roleRepository.findByIds(roleIds)
    return roles.filter(r => r.status === 1).map(r => r.name)
  }

  async hasRole(userId: string, role: string): Promise<boolean> {
    const names = await this.getUserRoleNames(userId)
    return names.includes(role)
  }

  /**
   * 创建角色
   */
  async createRole(data: CreateRoleData): Promise<Role> {
    debug(`创建角色: ${data.name}`)

    const existingRole = await roleRepository.findByName(data.name)
    if (existingRole) {
      throw new Error(`角色 ${data.name} 已存在`)
    }

    return await roleRepository.create({
      name: data.name,
      displayName: data.displayName,
      description: data.description || '',
      status: data.status ?? 1,
      isDefault: data.isDefault ?? false,
      dataScope: data.dataScope ?? 1
    })
  }

  /**
   * 更新角色
   */
  async updateRole(roleId: string, data: UpdateRoleData): Promise<Role | null> {
    debug(`更新角色: ${roleId}`)

    const updateData: any = {}
    if (data.displayName !== undefined) updateData.displayName = data.displayName
    if (data.description !== undefined) updateData.description = data.description
    if (data.status !== undefined) updateData.status = data.status
    if (data.isDefault !== undefined) updateData.isDefault = data.isDefault
    if (data.dataScope !== undefined) updateData.dataScope = data.dataScope

    await roleRepository.update(roleId, updateData)
    return await roleRepository.findById(roleId)
  }

  /**
   * 删除角色（连带解除用户绑定）
   */
  async deleteRole(roleId: string): Promise<boolean> {
    debug(`删除角色: ${roleId}`)

    await userRoleRepository.deleteByRoleId(roleId)
    const deleted = await roleRepository.deleteById(roleId)
    return deleted > 0
  }

  /**
   * 为用户分配角色（diff 增量，2026-11-18 需求 §7.2：先算差集再增删，
   * 取代原「先删后插」——无变动零写入，且不会出现中间空窗）
   */
  async assignRolesToUser(userId: string, roleIds: string[]): Promise<void> {
    const targetIds = Array.from(new Set(roleIds))
    const existing = await userRoleRepository.findByUserId(userId)
    const existingIds = existing.map(ur => ur.roleId)
    const toAdd = targetIds.filter(id => !existingIds.includes(id))
    const toRemove = existingIds.filter(id => !targetIds.includes(id))

    if (toAdd.length === 0 && toRemove.length === 0) {
      debug(`为用户分配角色: ${userId}, 无变动跳过`)
      return
    }
    debug(`为用户分配角色(diff): ${userId}, +[${toAdd.join(',')}] -[${toRemove.join(',')}]`)

    if (toRemove.length > 0) {
      await userRoleRepository.deleteByUserAndRoleIds(userId, toRemove)
    }
    if (toAdd.length > 0) {
      await userRoleRepository.batchCreate(userId, toAdd)
    }
  }

  /**
   * 获取用户的角色详情列表
   */
  async getUserRoles(userId: string): Promise<Role[]> {
    const userRoles = await userRoleRepository.findByUserId(userId)
    if (userRoles.length === 0) return []
    return await roleRepository.findByIds(userRoles.map(ur => ur.roleId))
  }

  /**
   * 获取角色列表（分页）
   */
  async getRoleList(criteria: { name?: string; status?: number }, current: number, size: number): Promise<PaginationResult<Role>> {
    return await roleRepository.findByCriteria(criteria, current, size)
  }

  // ============ 权限码体系（2026-11-18 重建，需求文档 §5.3）============

  /**
   * 是否超管（admin 短路放行一切，不查权限码）
   * 短路条件：user_roles 含 name='admin' 的启用角色
   */
  async isSuperAdmin(userId: string): Promise<boolean> {
    const userRoles = await userRoleRepository.findByUserId(userId)
    if (userRoles.length === 0) return false
    const roles = await roleRepository.findByIds(userRoles.map(ur => ur.roleId))
    return roles.some(r => r.name === 'admin' && r.status === 1)
  }

  /**
   * 权限码是否已在权限表登记（permMust 配置漂移告警用；停用也算已登记——停用是有意运维动作）
   */
  async permissionCodeExists(code: string): Promise<boolean> {
    const perm = await permissionRepository.findByCode(code)
    return perm !== null
  }

  /**
   * 获取用户权限码并集：Σ(所有启用角色).RolePermission → code（status=1）
   * 进程内缓存 TTL 60s；写操作调 clearPermissionCache() 全清
   */
  async getUserPermissionCodes(userId: string): Promise<string[]> {
    const cached = this.permCache.get(userId)
    if (cached && cached.expire > Date.now()) {
      return cached.codes
    }

    let codes: string[] = []
    const userRoles = await userRoleRepository.findByUserId(userId)
    if (userRoles.length > 0) {
      const roles = await roleRepository.findByIds(userRoles.map(ur => ur.roleId))
      const activeRoleIds = roles.filter(r => r.status === 1).map(r => r.id)
      if (activeRoleIds.length > 0) {
        const permissionIds = await rolePermissionRepository.findPermissionIdsByRoleIds(activeRoleIds)
        if (permissionIds.length > 0) {
          const perms = await permissionRepository.findByIds(permissionIds)
          codes = perms.filter(p => p.status === 1).map(p => p.code)
        }
      }
    }

    this.permCache.set(userId, { codes, expire: Date.now() + RoleService.PERM_TTL_MS })
    return codes
  }

  /** 权限码缓存全清（角色授权/权限点变更后调用；数据量小不做过细失效） */
  clearPermissionCache(): void {
    this.permCache.clear()
  }

  /** 角色已授权的 permissionId 集合（配置端回显） */
  async getRolePermissionIds(roleId: string): Promise<string[]> {
    return await rolePermissionRepository.findPermissionIdsByRoleId(roleId)
  }

  /**
   * 权限点启用/停用（权限点管理页 P2-4）
   * status 变更直接影响 getUserPermissionCodes 并集 → 缓存全清
   */
  async updatePermissionStatus(id: string, status: number): Promise<void> {
    if (status !== 0 && status !== 1) {
      throw new Error('status 只能为 0（停用）或 1（启用）')
    }
    const perm = await permissionRepository.findById(id)
    if (!perm) {
      throw new Error('权限点不存在')
    }
    await permissionRepository.update(id, { status } as any)
    this.clearPermissionCache()
  }

  /**
   * 手工补充权限点（source=manual，权限点管理页 P2-4；自动收集之外的运维兜底）
   * module 统一取码冒号前缀（§2.4 跨域引用以码为准）
   */
  async createManualPermission(data: { code: string; name: string; type: number; remark?: string }): Promise<void> {
    if (!/^[a-z][a-z0-9-]*:[a-z0-9-]+$/.test(data.code)) {
      throw new Error('权限码格式应为 域:动作（全小写，如 user:create）')
    }
    if (![1, 2, 3, 4].includes(data.type)) {
      throw new Error('type 只能为 1(page)/2(section)/3(action)/4(api)')
    }
    const exists = await permissionRepository.findByCode(data.code)
    if (exists) {
      throw new Error(`权限码已存在: ${data.code}`)
    }
    // 新码尚无任何 RolePermission 关联，不进任何用户码并集，无需清缓存
    await permissionRepository.create({
      code: data.code,
      name: data.name || data.code,
      type: data.type,
      module: data.code.split(':')[0],
      source: 2,
      status: 1,
      sortOrder: 0,
      remark: data.remark || null
    } as any)
  }

  /**
   * 完整权限树（配置端）：module → type 分组 → 叶子
   * 只返回启用权限点（status=0 停用 = 树中隐藏，存量授权保留）；
   * module/type 均为纯分组概念，父级不入库授权
   */
  async getPermissionTree(): Promise<PermissionModuleNode[]> {
    const perms = await permissionRepository.findAllEnabled()
    const apiCodeSet = new Set(perms.filter(p => p.type === 4).map(p => p.code))

    const moduleMap = new Map<string, PermissionModuleNode>()
    for (const p of perms) {
      let mod = moduleMap.get(p.module)
      if (!mod) {
        mod = { module: p.module, name: p.module, children: [] }
        moduleMap.set(p.module, mod)
      }
      const leaf: PermissionLeaf = {
        id: p.id,
        code: p.code,
        name: p.name,
        type: p.type,
        // action 与 api 共码（§2.3）：同码即背后有接口硬拦截
        apiBound: p.type === 3 && apiCodeSet.has(p.code),
        status: p.status,
        remark: p.remark
      }
      let group = mod.children.find(g => g.type === p.type)
      if (!group) {
        group = { type: p.type, children: [] }
        mod.children.push(group)
      }
      group.children.push(leaf)
    }

    const TYPE_ORDER = [1, 2, 3, 4]
    const tree = Array.from(moduleMap.values())
    tree.forEach(mod => mod.children.sort((a, b) => TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type)))
    tree.sort((a, b) => a.module.localeCompare(b.module))
    return tree
  }

  /**
   * 角色授权保存（事务内全量替换）
   * 依赖补齐（§2.4 防悬空授权）：授权 action/section 时自动补同域 page 码
   */
  async assignPermissionsToRole(roleId: string, permissionIds: string[]): Promise<void> {
    const uniqueIds = Array.from(new Set(permissionIds))
    debug(`角色授权: ${roleId}, ${uniqueIds.length} 个权限点`)

    const selected = await permissionRepository.findByIds(uniqueIds)
    const dependentModules = selected
      .filter(p => p.type === 2 || p.type === 3)
      .map(p => p.module)
    const finalIds = new Set(uniqueIds)
    if (dependentModules.length > 0) {
      const pagePerms = await permissionRepository.findByModulesAndType(
        Array.from(new Set(dependentModules)),
        1
      )
      pagePerms.forEach(p => finalIds.add(p.id))
    }

    const transaction = await sequelize.transaction()
    try {
      await rolePermissionRepository.replaceByRole(roleId, Array.from(finalIds), { transaction })
      await transaction.commit()
    } catch (err) {
      await transaction.rollback()
      throw err
    }

    this.clearPermissionCache()
  }

  /**
   * 前端 manifest 幂等同步（source=auto；type 按 pages/sections/actions 分组）
   * module 统一取码冒号前缀（§2.4 跨域引用以码为准）
   */
  async syncFrontendManifest(manifest: FrontendPermissionManifest): Promise<{ created: number; updated: number }> {
    let created = 0
    let updated = 0
    const count = (r: 'created' | 'updated' | 'skipped') => {
      if (r === 'created') created++
      else if (r === 'updated') updated++
    }

    const entries: Array<{ code: string; name: string; type: number }> = [
      ...(manifest.pages || []).map(p => ({ code: p.code, name: p.title || p.code, type: 1 })),
      ...(manifest.sections || []).map(s => ({ code: s.code, name: s.code, type: 2 })),
      ...(manifest.actions || []).map(a => ({ code: a.code, name: a.code, type: 3 }))
    ]

    for (const e of entries) {
      const module = e.code.split(':')[0] || 'unknown'
      count(await permissionRepository.upsertAuto({ code: e.code, name: e.name, type: e.type, module }))
    }

    this.clearPermissionCache()
    return { created, updated }
  }
}

export const roleService = new RoleService()
