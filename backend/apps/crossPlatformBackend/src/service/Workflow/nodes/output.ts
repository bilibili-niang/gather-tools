/**
 * 输出节点：汇总输出变量映射（输出名 → 引用路径），run 详情/下游消费用。
 */
import type { NodeExecutor } from '../types'
import { requireConfig } from '../types'
import { interpolateText } from '../utils/template'

export const outputNode: NodeExecutor = {
  type: 'output',
  name: '输出',
  icon: 'ExportOutlined',
  group: 'flow',
  outputHint: '按映射汇总的输出对象',
  configSchema: [
    {
      key: 'mapping',
      label: '输出映射',
      type: 'textarea',
      required: true,
      placeholder: '每行一条：输出名={{引用}}\n如：summary={{llm1.text}}',
      help: '每行「输出名={{上游引用}}」；无映射时透传全部上游 vars'
    }
  ],
  async run(ctx) {
    requireConfig(ctx, [])
    const lines = String(ctx.config.mapping || '')
      .split('\n')
      .map(s => s.trim())
      .filter(Boolean)
    if (!lines.length) return { ...ctx.vars }
    const out: Record<string, any> = {}
    for (const line of lines) {
      const m = line.match(/^([\w-]+)\s*=\s*(.+)$/)
      if (!m) throw new Error(`输出映射格式错误：${line}（应为 输出名={{引用}}）`)
      out[m[1]] = interpolateText(m[2], ctx.vars)
    }
    return out
  }
}
