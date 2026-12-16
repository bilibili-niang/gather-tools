import { Op, WhereOptions } from 'sequelize'
import Role from '@/schema/role'
import { BaseRepository } from './BaseRepository'

/**
 * 查找角色条件
 */
export interface FindRoleCriteria {
  name?: string
  status?: number
}

/**
 * 角色 Repository
 * 负责角色相关的数据访问
 */
export class RoleRepository extends BaseRepository<Role> {
  constructor() {
    super(Role)
  }

  /**
   * 根据条件查找角色（分页）
   * @param criteria 查询条件
   * @param current 当前页码
   * @param size 每页大小
   * @returns 分页结果
   */
  async findByCriteria(criteria: FindRoleCriteria, current: number, size: number) {
    const where: WhereOptions = {}

    if (criteria.name) {
      where.name = { [Op.like]: `%${criteria.name}%` }
    }

    if (criteria.status !== undefined) {
      where.status = criteria.status
    }

    return await this.paginate(
      { current, size },
      { where, order: [['createdAt', 'DESC']] }
    )
  }

  /**
   * 根据名称查找角色
   * @param name 角色名称
   * @returns 角色实例或 null
   */
  async findByName(name: string): Promise<Role | null> {
    return await this.model.findOne({ where: { name } })
  }

  /**
   * 获取默认角色
   * @returns 默认角色或 null
   */
  async findDefaultRole(): Promise<Role | null> {
    return await this.model.findOne({ where: { isDefault: true } })
  }

  async findByIds(ids: string[]): Promise<Role[]> {
    return await this.model.findAll({
      where: {
        id: {
          [Op.in]: ids
        }
      }
    })
  }
}

export const roleRepository = new RoleRepository()
