/**
 * Workflow Repository（2026-11-19 分页统一治理）
 *
 * 承接 WorkflowService 原直连 Model 手写 findAndCountAll 分页（AGENTS §17.19 纪律：
 * 数据访问收敛仓储层），改 BaseRepository 并行分页（count + findAll Promise.all，
 * 墙钟从「和」压成「最大值」）。查询口径与原实现一致。
 */
import { Op } from 'sequelize'
import WorkflowDefinition from '@/schema/workflow/WorkflowDefinition'
import WorkflowRun from '@/schema/workflow/WorkflowRun'
import { BaseRepository } from './BaseRepository'
import type { PaginationOptions, PaginationResult } from '@/types/common'

export default class WorkflowRepository extends BaseRepository<WorkflowDefinition> {
  constructor() {
    super(WorkflowDefinition)
  }

  /** 工作流定义分页（keyword 模糊可选，updatedAt 降序；并行分页） */
  async pageDefinitions(
    params: PaginationOptions & { keyword?: string }
  ): Promise<PaginationResult<WorkflowDefinition>> {
    const where = params.keyword ? { name: { [Op.like]: `%${params.keyword}%` } } : {}
    const findOptions = {
      where,
      order: [['updatedAt', 'DESC']],
      limit: params.size,
      offset: (params.current - 1) * params.size
    } as any
    const [rows, count] = await Promise.all([this.findAll(findOptions), this.count({ where } as any)])
    return { records: rows, total: count, current: params.current, size: params.size, pages: Math.ceil(count / params.size) }
  }

  /** 工作流运行分页（definitionId/status 过滤可选，id 降序；并行分页） */
  async pageRuns(
    params: PaginationOptions & { definitionId?: number; status?: string }
  ): Promise<PaginationResult<WorkflowRun>> {
    const where: Record<string, unknown> = {}
    if (params.definitionId) where.definitionId = params.definitionId
    if (params.status) where.status = params.status
    const findOptions = {
      where,
      order: [['id', 'DESC']],
      limit: params.size,
      offset: (params.current - 1) * params.size
    } as any
    const [rows, count] = await Promise.all([
      WorkflowRun.findAll(findOptions),
      WorkflowRun.count({ where } as any) as unknown as Promise<number>
    ])
    return { records: rows as WorkflowRun[], total: count, current: params.current, size: params.size, pages: Math.ceil(count / params.size) }
  }
}
