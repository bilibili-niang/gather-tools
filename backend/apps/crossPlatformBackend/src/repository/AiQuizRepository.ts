/**
 * AiQuiz Repository（2026-11-19 分页统一治理）
 *
 * 承接 AiQuizService 原直连 Model 手写 findAndCountAll 分页（后台记录列表），
 * 改 BaseRepository 并行分页。查询口径与原实现一致（theme/status 过滤、
 * createdAt 降序、ownerToken 不出列表）。
 */
import AiQuiz from '@/schema/quiz/AiQuiz'
import { BaseRepository } from './BaseRepository'
import type { PaginationOptions, PaginationResult } from '@/types/common'

export default class AiQuizRepository extends BaseRepository<AiQuiz> {
  constructor() {
    super(AiQuiz)
  }

  /** 后台记录分页（theme/status 过滤可选，createdAt 降序，ownerToken 排除；并行分页） */
  async pageAdminRecords(
    params: PaginationOptions & { theme?: string; status?: string }
  ): Promise<PaginationResult<AiQuiz>> {
    const where: Record<string, unknown> = {}
    if (params.theme) where.theme = params.theme
    if (params.status) where.status = params.status
    const findOptions = {
      where,
      order: [['createdAt', 'DESC']],
      limit: params.size,
      offset: (params.current - 1) * params.size,
      attributes: { exclude: ['ownerToken'] }
    } as any
    const [rows, count] = await Promise.all([this.findAll(findOptions), this.count(where as any)])
    return { records: rows, total: count, current: params.current, size: params.size, pages: Math.ceil(count / params.size) }
  }
}
