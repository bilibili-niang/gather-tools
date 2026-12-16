/**
 * JSON 提取节点：从任意变量按点路径取值/取数组（LLM JSON 输出拆字段的统一入口）。
 */
import type { NodeExecutor } from '../types'
import { NodeRunError, requireConfig } from '../types'
import { resolvePath, interpolateValue } from '../utils/template'

export const jsonExtractNode: NodeExecutor = {
  type: 'jsonExtract',
  name: 'JSON 提取',
  icon: 'Branch',
  group: 'data',
  outputHint: '{ value }（单值）或 { values }（通配数组取字段时）',
  configSchema: [
    { key: 'source', label: '数据源', type: 'text', required: true, placeholder: '{{llm1.json}}' },
    {
      key: 'path',
      label: '取值路径',
      type: 'text',
      required: true,
      placeholder: 'items[*].title 或 data.list[0].name',
      help: '支持点路径与下标；[*] 表示取数组每项字段（输出 values 数组）'
    }
  ],
  async run(ctx) {
    requireConfig(ctx, ['source', 'path'])
    const sourceVar = interpolateValue(String(ctx.config.source), { scope: ctx.vars })
    const path = String(ctx.config.path).trim()
    const wildcard = path.includes('[*]')
    if (!wildcard) {
      const value = resolvePath(sourceVar, path)
      if (value === undefined) throw new NodeRunError(`取值路径未命中：${path}`)
      return { value }
    }
    const [before, after] = path.split('[*]')
    const list = resolvePath(sourceVar, before)
    if (!Array.isArray(list)) throw new NodeRunError(`[*] 通配的左值不是数组：${before}（实际 ${typeof list}）`)
    const values = after
      ? list.map(item => resolvePath(item, after.replace(/^\./, ''))).filter(v => v !== undefined)
      : list
    return { values }
  }
}
