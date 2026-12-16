import { Op, WhereOptions } from 'sequelize'
import Permission from '@/schema/permission'
import { BaseRepository } from './BaseRepository'

/**
 * 权限点 Repository（权限体系重建 2026-11-18）
 * 负责 permissions 表数据访问；收集器 upsert / 树查询 / 分页排查均走 schema 查询。
 */
export class PermissionRepository extends BaseRepository<Permission> {
  constructor() {
    super(Permission)
  }

  /** 按 code 查找（收集器幂等 upsert、依赖补齐用） */
  async findByCode(code: string): Promise<Permission | null> {
    return await this.model.findOne({ where: { code } as WhereOptions })
  }

  /** 按 codes 批量查找 */
  async findByCodes(codes: string[]): Promise<Permission[]> {
    if (codes.length === 0) return []
    return await this.model.findAll({ where: { code: { [Op.in]: codes } } as WhereOptions })
  }

  /** 按 ids 查找（角色授权回显） */
  async findByIds(ids: string[]): Promise<Permission[]> {
    if (ids.length === 0) return []
    return await this.model.findAll({ where: { id: { [Op.in]: ids } } as WhereOptions })
  }

  /** 按 module 集合 + 类型查找（依赖补齐：action/section → 同域 page 码） */
  async findByModulesAndType(modules: string[], type: number): Promise<Permission[]> {
    if (modules.length === 0) return []
    return await this.model.findAll({
      where: { module: { [Op.in]: modules }, type } as WhereOptions
    })
  }

  /** 全量权限点（树构建用；含停用——树侧按 status 过滤展示） */
  async findAllEnabled(): Promise<Permission[]> {
    return await this.model.findAll({
      where: { status: 1 } as WhereOptions,
      order: [['module', 'ASC'], ['type', 'ASC'], ['sortOrder', 'ASC'], ['code', 'ASC']]
    })
  }

  /** 权限点分页列表（配置端运维排查；可按 module/type/status/keyword 筛） */
  async findByCriteria(
    criteria: { module?: string; type?: number; status?: number; code?: string },
    current: number,
    size: number
  ) {
    const where: WhereOptions = {}
    if (criteria.module) where.module = criteria.module
    if (criteria.type !== undefined) where.type = criteria.type
    if (criteria.status !== undefined) where.status = criteria.status
    if (criteria.code) where.code = { [Op.like]: `%${criteria.code}%` }
    return await this.paginate(
      { current, size },
      { where, order: [['module', 'ASC'], ['type', 'ASC'], ['sortOrder', 'ASC']] }
    )
  }

  /** 收集器 upsert：同 code 存在则按代码侧纠正 type/module/remark，manual 来源不碰 */
  async upsertAuto(data: {
    code: string
    name: string
    type: number
    module: string
    remark?: string
  }): Promise<'created' | 'updated' | 'skipped'> {
    const existing = await this.findByCode(data.code)
    if (!existing) {
      await this.model.create({
        code: data.code,
        name: data.name,
        type: data.type,
        module: data.module,
        source: 1,
        status: 1,
        remark: data.remark ?? null
      } as any)
      return 'created'
    }
    // manual 来源的码不自动纠正（人工维护优先）
    if (existing.source === 2) return 'skipped'
    const patch: Record<string, unknown> = {}
    if (existing.type !== data.type) patch.type = data.type
    if (existing.module !== data.module) patch.module = data.module
    if (data.remark !== undefined && existing.remark !== data.remark) patch.remark = data.remark
    if (Object.keys(patch).length > 0) {
      await existing.update(patch)
      return 'updated'
    }
    return 'skipped'
  }
}

export const permissionRepository = new PermissionRepository()
