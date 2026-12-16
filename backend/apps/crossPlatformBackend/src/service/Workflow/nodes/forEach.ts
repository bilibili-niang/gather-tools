/**
 * 循环遍历节点（forEach）：对数组变量逐项执行内联子步骤。
 * 循环体是节点配置（InlineStep 列表）而非图结构——画布不出现环，拓扑排序零改动（需求 §11 S2）。
 * 循环体内 ctx 注入 loop.item / loop.index，子步骤输出挂 vars[`__loop.<stepId>`]。
 * 失败策略：continue（默认，失败记入 failures 继续）/ break（失败中断整节点，抛错）。
 */
import type { NodeExecutor, InlineStep } from '../types'
import { NodeRunError, requireConfig } from '../types'
import { resolvePath, interpolateValue } from '../utils/template'

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms))

export const forEachNode: NodeExecutor = {
  type: 'forEach',
  name: '循环遍历',
  icon: 'Repeat',
  group: 'flow',
  outputHint: '{ count, results, failures }（results[i] = 每项子步骤输出数组）',
  configSchema: [
    { key: 'source', label: '数组来源', type: 'text', required: true, placeholder: '{{jsonExtract.values}}' },
    {
      key: 'onFailure',
      label: '单项失败策略',
      type: 'select',
      defaultValue: 'continue',
      options: [
        { label: '失败继续（记入 failures）', value: 'continue' },
        { label: '失败中断（整个节点报错）', value: 'break' }
      ]
    },
    { key: 'intervalMs', label: '每项间隔（毫秒，限速）', type: 'number', defaultValue: 0 }
  ],
  async run(ctx) {
    requireConfig(ctx, ['source'])
    if (!ctx.runSteps) throw new NodeRunError('forEach 需要引擎注入 runSteps 回调（循环体为空或引擎版本不匹配）')
    const body = (ctx.config.body || []) as InlineStep[]
    if (!Array.isArray(body) || body.length === 0) throw new NodeRunError('循环体为空（body 未配置子步骤）')
    const raw = typeof ctx.config.source === 'string' ? interpolateValue(ctx.config.source, { scope: ctx.vars }) : ctx.config.source
    const list = resolvePath({ v: raw }, 'v')
    if (!Array.isArray(list)) throw new NodeRunError(`循环来源不是数组（实际 ${typeof list}）`)
    const intervalMs = Math.max(0, Number(ctx.config.intervalMs || 0))
    const onFailure = ctx.config.onFailure === 'break' ? 'break' : 'continue'
    const results: Array<Record<string, any>> = []
    const failures: Array<{ index: number; error: string }> = []
    for (let index = 0; index < list.length; index++) {
      if (ctx.signal.aborted) throw new NodeRunError('节点已取消')
      try {
        const stepOutputs = await ctx.runSteps(body, { item: list[index], index })
        results.push(Object.assign({}, ...stepOutputs))
      } catch (e: any) {
        if (onFailure === 'break') throw new NodeRunError(`第 ${index} 项失败中断：${e?.message || e}`)
        failures.push({ index, error: String(e?.message || e) })
      }
      if (intervalMs > 0 && index < list.length - 1) await sleep(intervalMs)
    }
    return { count: list.length, results, failures }
  }
}
