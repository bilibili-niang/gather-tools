/**
 * 条件分支节点：三段式判断（左值引用 / 操作符 / 右值字面量），true/false 双出口。
 * 不开放自由表达式执行（安全边界，无 eval 注入面——需求 §11 S2）。
 */
import type { NodeExecutor } from '../types'
import { requireConfig } from '../types'
import { interpolateText } from '../utils/template'

const OPERATORS = ['eq', 'ne', 'gt', 'lt', 'gte', 'lte', 'contains', 'regex', 'empty', 'notEmpty'] as const
type Operator = (typeof OPERATORS)[number]

const asComparable = (raw: string): string | number => {
  const trimmed = raw.trim()
  const num = Number(trimmed)
  return trimmed !== '' && Number.isFinite(num) ? num : trimmed
}

export const conditionNode: NodeExecutor = {
  type: 'condition',
  name: '条件分支',
  icon: 'SplitNodes',
  group: 'flow',
  outputHint: '{ result: boolean, left, right }',
  configSchema: [
    { key: 'left', label: '左值', type: 'text', required: true, placeholder: '{{start.limit}}' },
    {
      key: 'operator',
      label: '操作符',
      type: 'select',
      required: true,
      defaultValue: 'eq',
      options: [
        { label: '等于', value: 'eq' },
        { label: '不等于', value: 'ne' },
        { label: '大于', value: 'gt' },
        { label: '小于', value: 'lt' },
        { label: '大于等于', value: 'gte' },
        { label: '小于等于', value: 'lte' },
        { label: '包含', value: 'contains' },
        { label: '正则匹配', value: 'regex' },
        { label: '为空', value: 'empty' },
        { label: '不为空', value: 'notEmpty' }
      ]
    },
    {
      key: 'right',
      label: '右值',
      type: 'text',
      placeholder: '字面量或 {{引用}}；「为空/不为空」时忽略',
      showIf: undefined
    }
  ],
  async run(ctx) {
    requireConfig(ctx, ['left', 'operator'])
    const operator = ctx.config.operator as Operator
    if (!OPERATORS.includes(operator)) throw new Error(`未知操作符：${operator}`)
    const leftRaw = interpolateText(String(ctx.config.left), ctx.vars)
    const rightRaw = ctx.config.right === undefined || ctx.config.right === '' ? '' : interpolateText(String(ctx.config.right), ctx.vars)
    const left = asComparable(String(leftRaw))
    const right = asComparable(String(rightRaw))
    let result: boolean
    switch (operator) {
      case 'eq':
        result = left === right
        break
      case 'ne':
        result = left !== right
        break
      case 'gt':
        result = left > right
        break
      case 'lt':
        result = left < right
        break
      case 'gte':
        result = left >= right
        break
      case 'lte':
        result = left <= right
        break
      case 'contains':
        result = String(left).includes(String(right))
        break
      case 'regex':
        result = new RegExp(String(right)).test(String(left))
        break
      case 'empty':
        result = String(leftRaw).trim() === ''
        break
      case 'notEmpty':
        result = String(leftRaw).trim() !== ''
        break
    }
    return { result, left, right, operator }
  }
}
