/**
 * 子工作流节点（v2 扩展，2026-10-21）：触发目标工作流并等待其终态。
 * 复用 workflowService.run（互斥/失败通知自然继承）；嵌套深度 >3 拒绝（防环）。
 * 目标定义的「输出」取其 output 节点的输出（无 output 节点则空对象）。
 */
import type { NodeExecutor } from '../types'
import { NodeRunError, requireConfig } from '../types'
import { workflowService } from '../WorkflowService'
import WorkflowRun from '@/schema/workflow/WorkflowRun'
import WorkflowRunStep from '@/schema/workflow/WorkflowRunStep'
import { interpolateText } from '../utils/template'
import { RUN_STATUS } from '@/config/workflowEnums'
import { Op } from 'sequelize'

const POLL_INTERVAL_MS = 3000
const MAX_WAIT_MS = 30 * 60 * 1000
const MAX_DEPTH = 3

export const subflowNode: NodeExecutor = {
  type: 'subflow',
  name: '子工作流',
  icon: 'ApartmentOutlined',
  group: 'flow',
  outputHint: '{ subRunId, status, output }（output = 目标工作流 output 节点的输出）',
  configSchema: [
    { key: 'definitionId', label: '目标工作流 id', type: 'number', required: true, placeholder: '工作流编排列表里的数字 id' },
    { key: 'input', label: '入参映射', type: 'textarea', placeholder: '每行一条：变量名={{引用}}\n如：title={{s.title}}' }
  ],
  async run(ctx) {
    requireConfig(ctx, ['definitionId'])
    if ((ctx.depth ?? 0) > MAX_DEPTH) throw new NodeRunError(`子工作流嵌套超过 ${MAX_DEPTH} 层（防环限制）`)
    const definitionId = Number(ctx.config.definitionId)
    if (!Number.isInteger(definitionId) || definitionId <= 0) throw new NodeRunError('definitionId 无效')
    // 入参映射：每行 变量名={{引用}}，复用全局插值器
    const input: Record<string, any> = {}
    for (const line of String(ctx.config.input || '').split('\n').map(s => s.trim()).filter(Boolean)) {
      const m = line.match(/^([\w-]+)\s*=\s*(.+)$/)
      if (!m) throw new NodeRunError(`入参映射格式错误：${line}（应为 变量名={{引用}}）`)
      input[m[1]] = interpolateText(m[2], ctx.vars)
    }
    // 触发（manual 口径：不受定时互斥限制；失败通知由目标定义自己的 settings 决定）
    const { runId: subRunId, skipped } = await workflowService.run(definitionId, input, 0, { source: 'manual' })
    if (skipped) {
      return { subRunId: 0, status: 'skipped', output: {}, skippedReason: `目标工作流 #${definitionId} 上一轮仍在运行` }
    }
    // 等待终态 + 取消透传（父节点取消 → 取消子 run）
    const started = Date.now()
    for (;;) {
      if (ctx.signal.aborted) {
        await workflowService.cancel(subRunId)
        throw new NodeRunError('节点已取消（子工作流一并取消）')
      }
      if (Date.now() - started > MAX_WAIT_MS) throw new NodeRunError(`等待子工作流超时（${MAX_WAIT_MS / 60000} 分钟）`)
      await new Promise(r => setTimeout(r, POLL_INTERVAL_MS))
      const run = await WorkflowRun.findByPk(subRunId)
      if (!run) throw new NodeRunError(`子运行不存在：${subRunId}`)
      const status = run.get('status') as string
      if (status === RUN_STATUS.RUNNING) continue
      if (status !== RUN_STATUS.SUCCESS) {
        throw new NodeRunError(`子工作流运行 #${subRunId} ${status}：${(run.get('error') as string) || '未记录错误'}`)
      }
      // 终态成功：取最后一个 output 节点的输出作为返回
      const steps = await WorkflowRunStep.findAll({
        where: { runId: subRunId, nodeType: 'output', status: { [Op.ne]: 'skipped' } },
        order: [['id', 'DESC']],
        limit: 1
      })
      const output = steps.length ? (steps[0].get('output') as Record<string, any>) : {}
      return { subRunId, status, output: output || {} }
    }
  }
}
