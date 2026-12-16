import Resume from '@/schema/resume'
import { BaseRepository } from './BaseRepository'
import { Op } from 'sequelize'

/**
 * 简历数据
 */
export interface ResumeData {
  id: string
  userId: string
  data?: string | object
  title?: string
  [key: string]: unknown
}

/**
 * 简历 Repository
 * 负责简历相关的数据访问
 */
export class ResumeRepository extends BaseRepository<Resume> {
  constructor() {
    super(Resume)
  }

  /**
   * 根据用户ID查询简历列表
   * @param userId 用户ID
   * @param current 当前页
   * @param size 每页大小
   * @param keyword 标题关键字 (title like, 2026-11-12 扩展④; 空/缺省不过滤)
   * @returns 分页结果 (固定 updatedAt desc)
   */
  async findByUserId(userId: string, current: number, size: number, keyword?: string, lang?: string) {
    const where: Record<string, unknown> = { userId }
    const kw = (keyword || '').trim()
    if (kw) {
      where.title = { [Op.like]: `%${kw}%` }
    }
    // lang 筛选 (2026-11-12 扩展⑨): 仅接受 zh/en
    const langTrim = (lang || '').trim()
    if (langTrim === 'zh' || langTrim === 'en') {
      where.lang = langTrim
    }
    return await this.paginate(
      { current, size },
      { where, order: [['updatedAt', 'DESC']] }
    )
  }

  /**
   * 根据ID和用户ID查询简历
   * @param id 简历ID
   * @param userId 用户ID
   * @returns 简历或null
   */
  async findByIdAndUserId(id: string, userId: string): Promise<Resume | null> {
    return await this.model.findOne({
      where: { id, userId }
    })
  }

  /**
   * 根据ID和用户ID更新简历
   * @param id 简历ID
   * @param userId 用户ID
   * @param data 更新数据
   * @returns 更新的记录数
   */
  async updateByIdAndUserId(id: string, userId: string, data: Partial<ResumeData>): Promise<number> {
    const [count] = await this.model.update(data, {
      where: { id, userId }
    })
    return count
  }

  /**
   * 根据ID和用户ID删除简历
   * @param id 简历ID
   * @param userId 用户ID
   * @returns 删除的记录数
   */
  async deleteByIdAndUserId(id: string, userId: string): Promise<number> {
    return await this.model.destroy({
      where: { id, userId }
    })
  }

  // ============================================================================
  // 公开接口方法（Phase 4 SSG 用）
  // ============================================================================
  //   启用条件：env RESUME_PUBLIC_V2_ENABLED=true
  //   行为：仅返回 isPublic=1 的简历基础字段
  //   详细启用步骤见 PUBLIC_API_README.md
  // ============================================================================

  /**
   * 查询"公开"简历列表（Phase 4 SSG 用）
   * @param limit 返回上限（由 Controller 用 query 校验，最大 5000）
   * @returns 基础字段列表
   */
  async findPublicList(limit: number): Promise<Array<{
    id: string | number
    title: string | null
    img: string | null
    updatedAt?: string
  }>> {
    const records = await this.model.findAll({
      attributes: ['id', 'title', 'img', 'updatedAt'],
      where: { isPublic: 1 },
      limit,
      order: [['updatedAt', 'DESC']]
    })
    return records.map((r: any) => {
      const json = typeof r.toJSON === 'function' ? r.toJSON() : r
      return {
        id: json.id,
        title: json.title ?? null,
        img: json.img ?? null,
        updatedAt: json.updatedAt
      }
    })
  }

  /**
   * 按 id 查询简历（Phase 4 SSG 用）
   * @param id 简历 ID
   * @returns 简历或 null（仅 isPublic=1 的简历返回，否则返 null）
   */
  async findPublicById(id: string): Promise<Record<string, unknown> | null> {
    const record = await this.model.findOne({ where: { id, isPublic: 1 } })
    if (!record) return null
    return typeof (record as any).toJSON === 'function'
      ? (record as any).toJSON()
      : (record as any)
  }

  /**
   * 按 id 与归属用户切换公开状态（2026-11-12 扩展①公开分享）
   * @returns 更新的记录数（0 = 不存在或非本人）
   */
  async updatePublicByIdAndUserId(id: string, userId: string, isPublic: number): Promise<number> {
    const [count] = await this.model.update(
      { isPublic },
      { where: { id, userId } }
    )
    return count
  }

  /**
   * 浏览量原子自增（2026-11-12 扩展①公开分享，§17.5 计数铁律：禁止读改写）
   * @returns 自增后的行
   */
  async incrementViewCount(id: string) {
    const [count] = await this.model.increment('viewCount', { by: 1, where: { id } })
    return count
  }
}

export const resumeRepository = new ResumeRepository()
