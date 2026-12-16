/**
 * Workflow 执行引擎（2026-10-19 S3）
 * 职责：落 run/step → 拓扑序逐节点执行 → realtimeEventBus 逐事件推 WS（workflow:run:<runId>）。
 * 纪律（需求 §11 S3 / §13）：WS 是观测通道（推送失败不影响执行），run/step 落库是事实源；
 * 节点错误如实落库终断 run，不写备选分支；单进程串行执行。
 */
import { Op } from 'sequelize'
import { info as logInfo, error as logError } from '@/config/log4j'
import { warnThrottled } from '@/utils/logThrottle'
import { realtimeEventBus } from '@/realtime/eventBus'
import { RUN_STATUS, STEP_STATUS } from '@/config/workflowEnums'
import type { RunStatus } from '@/config/workflowEnums'
import WorkflowDefinition from '@/schema/workflow/WorkflowDefinition'
import WorkflowRun from '@/schema/workflow/WorkflowRun'
import WorkflowRunStep, { serializeStepIo } from '@/schema/workflow/WorkflowRunStep'
import type { WorkflowNodeConfig, WorkflowEdgeConfig } from '@/schema/workflow/WorkflowDefinition'
import { validateGraph, topoSort } from './graph'
import { requireExecutor } from './nodeRegistry'
import { SKIPPED_MARKER } from './utils/template'
import { messageService } from '@/service/Message/MessageService'
import type { NodeRunContext, InlineStep } from './types'

const runEventKey = (runId: number) => `workflow:run:${runId}`

/** 观测通道：推送失败仅记日志，不影响执行（§13 读写分离纪律）。
 * warn + 按 run 5 分钟节流：LLM 流式 delta 逐事件调用，eventBus 故障时逐事件 error 会刷屏 app_log（2026-11-18 日志治理） */
const publishSafe = async (runId: number, data: Record<string, any>): Promise<void> => {
  try {
    await realtimeEventBus.publish({ key: runEventKey(runId), data })
  } catch (e: any) {
    warnThrottled(`ws-publish:${runId}`, 5 * 60 * 1000, `[WorkflowRun#${runId}] WS 推送失败（忽略，5 分钟节流）：${e?.message}`)
  }
}

/** 运行卡死判定：进程重启后 running 超过此时长的 run 标 failed */
const STALE_RUN_MS = 30 * 60 * 1000

export class WorkflowRunEngine {
  private activeRuns = new Map<number, AbortController>()

  /** 触发运行：落库后异步执行、立即返回 runId（§17.2 模式） */
  async startRun(definition: WorkflowDefinition, input: Record<string, any>, userId: number): Promise<number> {
    const nodes = definition.get('nodes') as WorkflowNodeConfig[]
    const edges = definition.get('edges') as WorkflowEdgeConfig[]
    const settings = (definition.get('settings') || null) as Record<string, any> | null
    validateGraph(nodes, edges)
    const run = await WorkflowRun.create({
      definitionId: definition.get('id') as number,
      definitionName: definition.get('name') as string,
      definitionSnapshot: { nodes, edges },
      input: input || null,
      status: RUN_STATUS.RUNNING,
      triggeredBy: userId || 'system'
    } as never)
    const runId = run.get('id') as number
    // 异步执行：不 await，异常全量落 run 行（不丢事实源）
    void this.execute(runId, nodes, edges, input || {}).catch(async (e: any) => {
      logError(`[WorkflowRun#${runId}] 引擎异常：${e?.message}`)
      await this.finishRun(runId, RUN_STATUS.FAILED, String(e?.message || e)).catch(() => {})
    })
    // 失败通知钩子（v2 自动化）：settings.onFailureNotifyUserId 配置后，失败投站内信；
    // 通知在 execute 的 catch 内做（含节点失败路径），此处只挂监听
    void this.watchFailure(runId, definition.get('name') as string, settings?.onFailureNotifyUserId)
    return runId
  }

  /** 失败通知：轮询 run 终态（run 由 execute 落库），failed 且配置了通知人则投 error 站内信 */
  private async watchFailure(runId: number, definitionName: string, notifyUserId?: string): Promise<void> {
    if (!notifyUserId) return
    for (let i = 0; i < 240; i++) {
      await new Promise(r => setTimeout(r, 5000))
      const run = await WorkflowRun.findByPk(runId)
      if (!run) return
      const status = run.get('status') as string
      if (status === 'running') continue
      if (status === RUN_STATUS.FAILED) {
        try {
          await messageService.notifyTaskEvent({
            userId: String(notifyUserId),
            type: 'workflow',
            jobId: `wf-run:${runId}`,
            level: 'error',
            title: `工作流「${definitionName}」运行失败（#${runId}）`,
            content: (run.get('error') as string) || '未记录错误信息'
          })
        } catch (e: any) {
          logError(`[WorkflowRun#${runId}] 失败通知投递异常：${e?.message}`)
        }
      }
      return
    }
  }

  /** 取消：置 cancelled 并中断当前节点（执行器经 signal 感知） */
  async cancel(runId: number): Promise<boolean> {
    const controller = this.activeRuns.get(runId)
    const run = await WorkflowRun.findByPk(runId)
    if (!run || run.get('status') !== RUN_STATUS.RUNNING) return false
    controller?.abort()
    await this.finishRun(runId, RUN_STATUS.CANCELLED, '管理员取消')
    await publishSafe(runId, { type: 'run_end', status: RUN_STATUS.CANCELLED, totalDurationMs: null })
    return true
  }

  /** 服务启动恢复：超时 running 标 failed（对齐 cron scheduler 重启恢复惯例） */
  async recoverStaleRuns(): Promise<number> {
    const stale = await WorkflowRun.findAll({
      where: { status: RUN_STATUS.RUNNING, createdAt: { [Op.lt]: new Date(Date.now() - STALE_RUN_MS) } }
    })
    for (const run of stale) {
      const runId = run.get('id') as number
      await this.finishRun(runId, RUN_STATUS.FAILED, '服务重启中断（运行超时被回收）')
      logInfo(`[WorkflowRun#${runId}] 超时 running 已回收为 failed`)
    }
    return stale.length
  }

  private async finishRun(runId: number, status: RunStatus, error?: string): Promise<void> {
    const run = await WorkflowRun.findByPk(runId)
    if (!run) return
    const started = run.get('createdAt') as Date
    await run.update({
      status,
      error: error || null,
      endedAt: new Date(),
      totalDurationMs: started ? Date.now() - new Date(started).getTime() : null
    } as never)
    this.activeRuns.delete(runId)
  }

  /** 执行主体：拓扑序遍历；条件边的 sourceHandle 决定下游激活/跳过 */
  private async execute(runId: number, nodes: WorkflowNodeConfig[], edges: WorkflowEdgeConfig[], input: Record<string, any>): Promise<void> {
    const controller = new AbortController()
    this.activeRuns.set(runId, controller)
    const startedAt = Date.now()
    const check = validateGraph(nodes, edges)
    const order = topoSort(check)
    const nodeById = new Map(nodes.map(n => [n.id, n]))
    const vars: Record<string, any> = {}
    // 边激活表：nodeId → 该节点是否有任一激活入边
    const edgeActive = new Map<string, boolean>()
    await publishSafe(runId, { type: 'run_start', runId, ts: startedAt })
    try {
      for (const nodeId of order) {
        const node = nodeById.get(nodeId)!
        const incoming = edges.filter(e => e.target === nodeId)
        // start 节点无入边直接执行；其余节点需有激活入边（条件 false 支路 → skipped）
        const active = node.type === 'start' || incoming.some(e => edgeActive.get(`${e.source}->${e.target}`) !== false)
        if (!active) {
          for (const e of edges.filter(x => x.source === nodeId)) {
            edgeActive.set(`${e.source}->${e.target}`, false)
          }
          // 占位 marker：下游汇聚节点引用 skipped 支路输出解析为空串（template.ts 契约）
          vars[nodeId] = { __skipped: true }
          await this.writeStep(runId, node, STEP_STATUS.SKIPPED, '上游条件分支未命中', null, null, null)
          await publishSafe(runId, { type: 'node_end', nodeId, status: STEP_STATUS.SKIPPED, durationMs: 0 })
          continue
        }
        const _stepInput = nodeId === check.startId ? input : undefined
        if (node.type === 'start') vars.__input__ = input
        await this.runNode(runId, node, vars, controller.signal, edges, edgeActive, 0)
      }
      await this.finishRun(runId, RUN_STATUS.SUCCESS)
      await publishSafe(runId, { type: 'run_end', status: RUN_STATUS.SUCCESS, totalDurationMs: Date.now() - startedAt })
    } catch (e: any) {
      const aborted = controller.signal.aborted
      await this.finishRun(runId, aborted ? RUN_STATUS.CANCELLED : RUN_STATUS.FAILED, String(e?.message || e))
      await publishSafe(runId, {
        type: 'run_end',
        status: aborted ? RUN_STATUS.CANCELLED : RUN_STATUS.FAILED,
        totalDurationMs: Date.now() - startedAt,
        error: String(e?.message || e)
      })
    }
  }

  /** 执行单节点：建 step → publish node_start → run → publish node_end；条件节点回写出边激活态 */
  private async runNode(
    runId: number,
    node: WorkflowNodeConfig,
    vars: Record<string, any>,
    signal: AbortSignal,
    edges: WorkflowEdgeConfig[],
    edgeActive: Map<string, boolean>,
    depth = 0
  ): Promise<void> {
    const executor = requireExecutor(node.type)
    const stepStart = Date.now()
    // 通用前置条件（v2 扩展）：config.skipWhen 引用解析为真值 → 节点跳过（泛化自 panCrawlPersist 的
    // AI 判重跳过——所有节点可用，如「上游 LLM 判定失败则跳过本节点」「循环体内命中关键词才执行」）
    const skipWhenRaw = (node.config || {}).skipWhen
    if (skipWhenRaw !== undefined && skipWhenRaw !== null && skipWhenRaw !== '') {
      const { interpolateValue } = await import('./utils/template')
      const flag = interpolateValue(String(skipWhenRaw), { scope: vars })
      if (flag === true || flag === 'true') {
        for (const e of edges.filter(x => x.source === node.id)) {
          edgeActive.set(`${e.source}->${e.target}`, true)
        }
        vars[node.id] = SKIPPED_MARKER
        await this.writeStep(runId, node, STEP_STATUS.SKIPPED, 'skipWhen 条件命中，跳过执行', serializeStepIo(node.config), null, null)
        await publishSafe(runId, { type: 'node_end', nodeId: node.id, status: STEP_STATUS.SKIPPED, durationMs: 0 })
        return
      }
    }
    await this.writeStep(runId, node, STEP_STATUS.RUNNING, null, serializeStepIo(node.config), null, null)
    await publishSafe(runId, { type: 'node_start', nodeId: node.id, nodeType: node.type, nodeName: node.name ?? node.id, ts: stepStart })
    const ctx: NodeRunContext = {
      nodeId: node.id,
      nodeName: node.name ?? node.id,
      runId,
      depth,
      config: node.config || {},
      vars,
      signal,
      onDelta: executor.type === 'llm' ? (delta: string) => { void publishSafe(runId, { type: 'llm_delta', nodeId: node.id, delta }) } : undefined,
      runSteps:
        executor.type === 'forEach'
          ? async (steps: InlineStep[], loop) => {
              const outputs: Array<Record<string, any>> = []
              // 循环体插值面：全局 vars + item/index（浅拷贝，不污染全局 vars）；
              // 子步骤输出以 step.id 挂快照——循环体内后续步骤可直接 {{stepId.…}} 引用
              const loopVars: Record<string, any> = { ...vars, item: loop.item, index: loop.index }
              for (const step of steps) {
                const stepExecutor = requireExecutor(step.type)
                const loopCtx: NodeRunContext = {
                  nodeId: step.id,
                  nodeName: step.name ?? step.id,
                  runId,
                  config: step.config || {},
                  vars: loopVars,
                  loop,
                  signal
                }
                const out = await stepExecutor.run(loopCtx)
                loopVars[step.id] = out
                vars[`__loop.${step.id}`] = out
                outputs.push(out)
              }
              return outputs
            }
          : undefined
    }
    try {
      const output = await executor.run(ctx)
      vars[node.id] = output
      // 条件节点：按 result 回写 true/false 出边激活态（sourceHandle 缺省视为 true 口）
      if (node.type === 'condition') {
        for (const e of edges.filter(x => x.source === node.id)) {
          const expectTrue = e.sourceHandle !== 'false'
          edgeActive.set(`${e.source}->${e.target}`, output.result === expectTrue)
        }
      } else {
        for (const e of edges.filter(x => x.source === node.id)) {
          edgeActive.set(`${e.source}->${e.target}`, true)
        }
      }
      await this.writeStep(runId, node, STEP_STATUS.SUCCESS, null, serializeStepIo(node.config), serializeStepIo(output), (output as any)?.usage ?? null, Date.now() - stepStart)
      await publishSafe(runId, { type: 'node_end', nodeId: node.id, status: STEP_STATUS.SUCCESS, output, usage: (output as any)?.usage ?? null, durationMs: Date.now() - stepStart })
    } catch (e: any) {
      await this.writeStep(runId, node, STEP_STATUS.ERROR, String(e?.message || e), serializeStepIo(node.config), null, null, Date.now() - stepStart)
      await publishSafe(runId, { type: 'node_end', nodeId: node.id, status: STEP_STATUS.ERROR, error: String(e?.message || e), durationMs: Date.now() - stepStart })
      throw e
    }
  }

  private async writeStep(
    runId: number,
    node: WorkflowNodeConfig,
    status: string,
    error: string | null,
    input: Record<string, any> | null,
    output: Record<string, any> | null,
    usage: Record<string, any> | null,
    durationMs?: number
  ): Promise<void> {
    // 同一 run+node 的 step 行：running 行先建、终态就地 update（幂等，事件重放不产生重复行）
    const existing = await WorkflowRunStep.findOne({ where: { runId, nodeId: node.id, status: STEP_STATUS.RUNNING } })
    if (existing) {
      await existing.update({ status, error, output, usage, durationMs: durationMs ?? null, endedAt: new Date() } as never)
      return
    }
    await WorkflowRunStep.create({
      runId,
      nodeId: node.id,
      nodeType: node.type,
      nodeName: node.name ?? node.id,
      status,
      input,
      output,
      error,
      usage,
      durationMs: durationMs ?? null
    } as never)
  }
}

export const workflowRunEngine = new WorkflowRunEngine()
