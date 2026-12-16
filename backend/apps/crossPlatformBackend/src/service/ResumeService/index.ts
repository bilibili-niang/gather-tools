import { resumeRepository, } from '@/repository/ResumeRepository'
import { Model } from 'sequelize'

/**
 * 创建简历数据 (白名单字段, 不接受任意键透传)
 */
export interface CreateResumeData {
  userId: string
  data?: object
  img?: string
  title?: string
  lang?: string
}

/**
 * 更新简历数据 (白名单字段, 不接受任意键透传)
 */
export interface UpdateResumeData {
  data?: object
  img?: string
  title?: string
}

/**
 * 简历列表项
 */
export interface ResumeListItem {
  id: string
  userId: string
  data: object
  title?: string
  createdAt?: Date
  updatedAt?: Date
}

/**
 * 简历 Service
 * 处理简历相关的业务逻辑
 */
export class ResumeService {
  /**
   * 将简历数据转换为普通对象
   * 处理 data 字段的 JSON 解析
   */
  private toPlain(resume: Model | null | any): ResumeListItem {
    if (!resume) {
      return { id: '', userId: '', data: {} }
    }

    // 转换为普通对象
    const base = (typeof resume.toJSON === 'function' ? resume.toJSON() : resume) as ResumeListItem & { data: string | object }

    // 处理 data 字段
    try {
      if (typeof base?.data === 'string') {
        base.data = JSON.parse(base.data || '{}')
      } else if (!base?.data || typeof base.data !== 'object') {
        base.data = {}
      }
    } catch {
      base.data = {}
    }

    return base
  }

  /**
   * 创建简历
   * @param data 简历数据
   * @returns 创建的简历
   */
  async create(data: CreateResumeData): Promise<ResumeListItem> {
    // 字段白名单 + data 对象转 JSON 字符串 (2026-11-12: 防字段注入)
    const createData: { userId: string; data?: string; img?: string; title?: string; lang?: string } = {
      userId: data.userId
    }
    if (data.data && typeof data.data === 'object') {
      createData.data = JSON.stringify(data.data)
    }
    if (data.img !== undefined) createData.img = data.img
    if (data.title !== undefined) createData.title = data.title
    // lang 白名单校验 (2026-11-12 扩展⑨): 仅 zh/en, 非法值不传走列默认 zh
    if (data.lang === 'zh' || data.lang === 'en') createData.lang = data.lang

    const resume = await resumeRepository.create(createData)
    // @ts-ignore
    return this.toPlain(resume)
  }

  /**
   * 获取用户简历列表
   * @param userId 用户ID
   * @param current 当前页
   * @param size 每页大小
   * @param keyword 标题关键字 (2026-11-12 扩展④)
   * @returns 标准分页格式 { records, total, size, current, pages }
   */
  async getResumeList(userId: string, current: number, size: number, keyword?: string, lang?: string) {
    const result = await resumeRepository.findByUserId(userId, current, size, keyword, lang)

    // 直接返回标准分页格式，records 需要做 toPlain 转换
    return {
      records: result.records.map((r) => this.toPlain(r)),
      total: result.total,
      size: result.size,
      current: result.current,
      pages: result.pages
    }
  }

  /**
   * 获取简历详情
   * @param id 简历ID
   * @param userId 用户ID
   * @returns 简历详情或null
   */
  async getResumeDetail(id: string, userId: string): Promise<ResumeListItem | null> {
    const resume = await resumeRepository.findByIdAndUserId(id, userId)
    if (!resume) {
      return null
    }
    return this.toPlain(resume)
  }

  /**
   * 更新简历
   * @param id 简历ID
   * @param userId 用户ID
   * @param data 更新数据
   * @returns 更新后的简历或null
   */
  async update(id: string, userId: string, data: UpdateResumeData): Promise<ResumeListItem | null> {
    // 字段白名单 (data/img/title): 忽略任何 userId 等注入字段 (2026-11-12 越权修复)
    const updateData: { data?: string; img?: string; title?: string } = {}
    if (data.data && typeof data.data === 'object') {
      updateData.data = JSON.stringify(data.data)
    }
    if (data.img !== undefined) updateData.img = data.img
    if (data.title !== undefined) updateData.title = data.title

    const count = await resumeRepository.updateByIdAndUserId(id, userId, updateData)

    if (count === 0) {
      return null
    }

    // 返回更新后的数据
    const latest = await resumeRepository.findByIdAndUserId(id, userId)
    // @ts-ignore
    return latest ? this.toPlain(latest) : null
  }

  /**
   * 删除简历
   * @param id 简历ID
   * @param userId 用户ID
   * @returns 删除的记录数
   */
  async deleteResume(id: string, userId: string): Promise<number> {
    return await resumeRepository.deleteByIdAndUserId(id, userId)
  }

  /**
   * 公开简历列表（SSG build 阶段专用，2026-10-26 分层整改 B3：
   * PublicController 原直调 repository 违反 §8.1，收敛为 service 转发）
   * @param limit 拉取上限
   */
  async findPublicList(limit: number) {
    return await resumeRepository.findPublicList(limit)
  }

  /**
   * 公开简历详情（SSG 用；不区分不存在与未公开由 controller 统一 404）
   */
  async findPublicById(id: string) {
    return await resumeRepository.findPublicById(id)
  }

  /**
   * 切换公开状态（2026-11-12 扩展①公开分享；归属校验在 repository where 层）
   * @returns 更新的记录数，0 = 不存在或非本人
   */
  async togglePublic(id: string, userId: string, isPublic: number): Promise<number> {
    return await resumeRepository.updatePublicByIdAndUserId(id, userId, isPublic)
  }

  /**
   * 复制简历（2026-11-12 扩展④列表管理）
   * 服务端深拷贝 data/img，副本命名 "<原标题> 副本"，viewCount/isPublic 归零。
   * @returns 副本或 null（源不存在/非本人）
   */
  async copyResume(id: string, userId: string): Promise<ResumeListItem | null> {
    const source = await resumeRepository.findByIdAndUserId(id, userId)
    if (!source) return null
    const plain = typeof (source as any).toJSON === 'function' ? (source as any).toJSON() : (source as any)
    const copy = await resumeRepository.create({
      userId,
      data: typeof plain.data === 'string' ? plain.data : JSON.stringify(plain.data || {}),
      img: plain.img || '',
      title: `${plain.title || '未命名简历'} 副本`,
      lang: plain.lang === 'en' ? 'en' : 'zh'
    })
    // @ts-ignore
    return this.toPlain(copy)
  }

  /**
   * 重命名（2026-11-12 扩展④列表管理；归属 where 层校验）
   * @returns 更新记录数，0 = 不存在或非本人
   */
  async renameResume(id: string, userId: string, title: string): Promise<number> {
    return await resumeRepository.updateByIdAndUserId(id, userId, { title })
  }

  /**
   * 公开查看 + 浏览量自增（2026-11-12 扩展①公开分享）
   * 仅 isPublic=1 返回；自增用 increment 原子操作（§17.5）。
   * 响应只吐渲染所需白名单字段，不暴露 userId/内部时间戳以外的列。
   */
  async viewPublic(id: string) {
    const resume = await resumeRepository.findPublicById(id)
    if (!resume) return null
    // 原子自增浏览量（fire-and-forget 语义：计数失败不阻塞查看）
    await resumeRepository.incrementViewCount(id)
    const plain = resume as { id?: unknown; title?: unknown; data?: unknown; viewCount?: unknown; updatedAt?: unknown }
    return {
      id: plain.id,
      title: plain.title,
      data: plain.data,
      viewCount: plain.viewCount,
      updatedAt: plain.updatedAt
    }
  }
}

export const resumeService = new ResumeService()
