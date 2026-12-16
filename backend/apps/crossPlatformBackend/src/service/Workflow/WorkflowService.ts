/**
 * Workflow 定义与运行管理服务（2026-10-19 S4）
 * CRUD + 运行列表/详情；执行本体在 RunEngine（职责单一）。
 */
import { Op } from 'sequelize'
import { BusinessError } from '@behind/utils'
import WorkflowDefinition from '@/schema/workflow/WorkflowDefinition'
import WorkflowRun from '@/schema/workflow/WorkflowRun'
import WorkflowRunStep from '@/schema/workflow/WorkflowRunStep'
import WorkflowRepository from '@/repository/WorkflowRepository'
import { RUN_STATUS } from '@/config/workflowEnums'
import { workflowRunEngine } from './RunEngine'
import { validateGraph } from './graph'
import { randomUUID } from 'node:crypto'
import seq from '@/config/db'
import type { WorkflowEdgeConfig, WorkflowNodeConfig } from '@/schema/workflow/WorkflowDefinition'

export interface DefinitionPayload {
  name: string
  description?: string
  nodes: WorkflowNodeConfig[]
  edges: WorkflowEdgeConfig[]
}

export class WorkflowService {
  private workflowRepo = new WorkflowRepository()

  async create(payload: DefinitionPayload, _userId: number): Promise<Record<string, any>> {
    validateGraph(payload.nodes, payload.edges)
    const row = await WorkflowDefinition.create({
      name: payload.name,
      description: payload.description || '',
      nodes: payload.nodes,
      edges: payload.edges,
      enabled: true
    } as never)
    return row.get({ plain: true }) as Record<string, any>
  }

  async update(id: number, payload: DefinitionPayload): Promise<Record<string, any>> {
    const row = await WorkflowDefinition.findByPk(id)
    if (!row) throw new BusinessError(`工作流不存在：${id}`)
    validateGraph(payload.nodes, payload.edges)
    await row.update({
      name: payload.name,
      description: payload.description || '',
      nodes: payload.nodes,
      edges: payload.edges
    } as never)
    return row.get({ plain: true }) as Record<string, any>
  }

  async remove(id: number): Promise<void> {
    const row = await WorkflowDefinition.findByPk(id)
    if (!row) throw new BusinessError(`工作流不存在：${id}`)
    // run 保留（靠 definitionSnapshot 冗余可读），仅删定义
    await row.destroy()
  }

  async detail(id: number): Promise<Record<string, any>> {
    const row = await WorkflowDefinition.findByPk(id)
    if (!row) throw new BusinessError(`工作流不存在：${id}`)
    return row.get({ plain: true }) as Record<string, any>
  }

  async list(params: { current: number; size: number; keyword?: string }): Promise<{
    records: Array<Record<string, any>>
    total: number
    current: number
    size: number
  }> {
    const { records: rows, total } = await this.workflowRepo.pageDefinitions({
      current: params.current,
      size: params.size,
      keyword: params.keyword
    })
    const records = rows.map(r => (r as any).get({ plain: true }) as Record<string, any>)
    // 最近一次运行效果（v2 用户诉求：列表直接看到每个工作流跑起来的样子）
    if (records.length) {
      const ids = records.map(r => r.id as number)
      const recent = await WorkflowRun.findAll({
        where: { definitionId: { [Op.in]: ids } },
        order: [['id', 'DESC']],
        limit: ids.length * 10
      })
      const lastByDefinition = new Map<number, any>()
      for (const run of recent) {
        const plain = run.get({ plain: true }) as Record<string, any>
        if (!lastByDefinition.has(plain.definitionId)) {
          lastByDefinition.set(plain.definitionId, {
            runId: plain.id,
            status: plain.status,
            totalDurationMs: plain.totalDurationMs,
            error: plain.error,
            createdAt: plain.createdAt
          })
        }
      }
      for (const r of records) r.lastRun = lastByDefinition.get(r.id as number) ?? null
    }
    return { records, total, current: params.current, size: params.size }
  }

  async run(
    definitionId: number,
    input: Record<string, any>,
    userId: number,
    opts?: { source?: 'manual' | 'cron' }
  ): Promise<{ runId: number; skipped?: boolean }> {
    const definition = await WorkflowDefinition.findByPk(definitionId)
    if (!definition) throw new BusinessError(`工作流不存在：${definitionId}`)
    if (!definition.get('enabled')) throw new BusinessError(`工作流已停用：${definitionId}`)
    // 自动触发互斥（v2）：同定义有 running 未结束则跳过本次（手动不受限——并发各自独立 runId）
    if (opts?.source === 'cron') {
      const running = await WorkflowRun.findOne({ where: { definitionId, status: RUN_STATUS.RUNNING } })
      if (running) return { runId: 0, skipped: true }
    }
    const runId = await workflowRunEngine.startRun(definition, input, userId)
    return { runId }
  }

  /**
   * Webhook 触发（v2 扩展）：settings.webhookToken 即凭证（definition 详情不下发明文，仅重置）。
   * 与 cron 同互斥语义；input 取 HTTP body/query 合并。
   */
  async runByWebhook(token: string, input: Record<string, any>): Promise<{ runId: number; skipped?: boolean }> {
    const definition = await WorkflowDefinition.findOne({
      where: { settings: { webhookToken: token }, enabled: 1 }
    })
    if (!definition || (definition.get('settings') as any)?.webhookToken !== token) {
      throw new BusinessError('webhook token 无效')
    }
    return this.run(definition.get('id') as number, input, 0, { source: 'cron' })
  }

  /** 重置 webhook token（列表操作触发）；无 token 则生成 */
  async resetWebhookToken(id: number): Promise<string> {
    const definition = await WorkflowDefinition.findByPk(id)
    if (!definition) throw new BusinessError(`工作流不存在：${id}`)
    const token = randomUUID().replace(/-/g, '')
    const settings = (definition.get('settings') || {}) as Record<string, any>
    await definition.update({ settings: { ...settings, webhookToken: token } } as never)
    return token
  }

  /** 查看 webhook token（未生成过则现场生成，保证幂等可用） */
  async getWebhookToken(id: number): Promise<string> {
    const definition = await WorkflowDefinition.findByPk(id)
    if (!definition) throw new BusinessError(`工作流不存在：${id}`)
    const settings = (definition.get('settings') || {}) as Record<string, any>
    if (settings.webhookToken) return settings.webhookToken
    return this.resetWebhookToken(id)
  }

  async cancel(runId: number): Promise<{ cancelled: boolean }> {
    return { cancelled: await workflowRunEngine.cancel(runId) }
  }

  /**
   * 批量真删除运行记录（2026-11-26 运行历史批量清理需求）：硬删（workflow_run 无 paranoid）。
   * 事务内先删步骤日志（workflow_run_step 按 runId）再删运行行，防孤儿步骤；
   * 跳过 status=running——运行中的 run 被删会让引擎状态悬挂、WS 进度写入打空，
   * skippedRunning 返回给前端提示（先取消再删）。传入不存在的 id 幂等忽略。
   */
  async deleteRuns(ids: number[]): Promise<{ deleted: number; stepsDeleted: number; skippedRunning: number }> {
    const unique = [...new Set(ids.map(Number).filter(n => Number.isFinite(n)))]
    if (!unique.length) return { deleted: 0, stepsDeleted: 0, skippedRunning: 0 }
    return seq.transaction(async (transaction) => {
      const rows = await WorkflowRun.findAll({
        where: { id: unique },
        attributes: ['id', 'status'],
        transaction,
        raw: true
      }) as Array<{ id: number; status: string }>
      const deletable = rows.filter(r => r.status !== RUN_STATUS.RUNNING).map(r => Number(r.id))
      const skippedRunning = rows.length - deletable.length
      if (!deletable.length) return { deleted: 0, stepsDeleted: 0, skippedRunning }
      const stepsDeleted = await WorkflowRunStep.destroy({ where: { runId: deletable }, transaction })
      const deleted = await WorkflowRun.destroy({ where: { id: deletable }, transaction })
      return { deleted, stepsDeleted, skippedRunning }
    })
  }

  async runList(params: { current: number; size: number; definitionId?: number; status?: string }): Promise<{
    records: Array<Record<string, any>>
    total: number
    current: number
    size: number
  }> {
    const { records: rows, total } = await this.workflowRepo.pageRuns({
      current: params.current,
      size: params.size,
      definitionId: params.definitionId,
      status: params.status
    })
    const records = rows.map(r => {
      const plain = (r as any).get({ plain: true }) as Record<string, any>
      // 列表行剥掉大 JSON 快照，只留元信息
      const { definitionSnapshot: _drop, ...meta } = plain
      return meta
    })
    return { records, total, current: params.current, size: params.size }
  }

  async runDetail(runId: number): Promise<Record<string, any>> {
    const run = await WorkflowRun.findByPk(runId)
    if (!run) throw new BusinessError(`运行不存在：${runId}`)
    const steps = await WorkflowRunStep.findAll({ where: { runId }, order: [['id', 'ASC']] })
    const createdAt = run.get('createdAt') as Date | null
    // 主表只保留 14 天；更早的 run 若步骤为空，说明已归档，前端据此提示而不是“暂无步骤”
    const stepsArchived = steps.length === 0 && createdAt instanceof Date
      && createdAt.getTime() < Date.now() - 14 * 24 * 60 * 60 * 1000
    return {
      ...(run.get({ plain: true }) as Record<string, any>),
      steps: steps.map(s => s.get({ plain: true })),
      stepsArchived
    }
  }
}

export const workflowService = new WorkflowService()
