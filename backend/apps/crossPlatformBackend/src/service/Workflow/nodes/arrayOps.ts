/**
 * 数组处理节点：filter / sort / slice / pluck / unique / length 单节点操作枚举。
 */
import type { NodeExecutor } from '../types'
import { NodeRunError, requireConfig } from '../types'
import { resolvePath, interpolateValue } from '../utils/template'

type Op = 'filter' | 'sort' | 'slice' | 'pluck' | 'unique' | 'length'

export const arrayOpsNode: NodeExecutor = {
  type: 'arrayOps',
  name: '数组处理',
  icon: 'OrderedList',
  group: 'data',
  outputHint: '{ list } 或 { count }（length）',
  configSchema: [
    { key: 'source', label: '数组来源', type: 'text', required: true, placeholder: '{{jsonExtract.values}}' },
    {
      key: 'op',
      label: '操作',
      type: 'select',
      required: true,
      options: [
        { label: '过滤（保留匹配项）', value: 'filter' },
        { label: '排序（按字段）', value: 'sort' },
        { label: '截取片段', value: 'slice' },
        { label: '抽取字段', value: 'pluck' },
        { label: '去重', value: 'unique' },
        { label: '取长度', value: 'length' }
      ]
    },
    { key: 'field', label: '字段名', type: 'text', placeholder: 'sort 按 / pluck 取 / filter 匹配的字段', showIf: undefined },
    { key: 'keyword', label: '匹配值', type: 'text', placeholder: 'filter：字段值包含此串（或为空=过滤空项）', showIf: undefined },
    { key: 'order', label: '排序方向', type: 'select', defaultValue: 'desc', options: [{ label: '降序', value: 'desc' }, { label: '升序', value: 'asc' }], showIf: undefined },
    { key: 'start', label: '起始下标', type: 'number', showIf: undefined },
    { key: 'count', label: '取多少项', type: 'number', showIf: undefined }
  ],
  async run(ctx) {
    requireConfig(ctx, ['source', 'op'])
    const list = resolvePath({ v: interpolateSource(ctx.config.source, ctx.vars) }, 'v')
    if (!Array.isArray(list)) throw new NodeRunError(`数组来源不是数组（实际 ${typeof list}）`)
    const op = ctx.config.op as Op
    const field = ctx.config.field ? String(ctx.config.field) : ''
    switch (op) {
      case 'filter': {
        const kw = ctx.config.keyword ? String(ctx.config.keyword) : ''
        const filtered = kw
          ? list.filter(item => {
              const v = field ? (item as any)?.[field] : item
              return String(v ?? '').includes(kw)
            })
          : list.filter(item => (field ? (item as any)?.[field] : item) !== null && (item as any)?.[field] !== undefined && (item as any)?.[field] !== '')
        return { list: filtered }
      }
      case 'sort': {
        if (!field) throw new NodeRunError('sort 需要指定字段名')
        const dir = ctx.config.order === 'asc' ? 1 : -1
        return {
          list: [...list].sort((a, b) => {
            const av = (a as any)?.[field]
            const bv = (b as any)?.[field]
            if (av === bv) return 0
            return (av > bv ? 1 : -1) * dir
          })
        }
      }
      case 'slice': {
        const start = Number(ctx.config.start || 0)
        const count = ctx.config.count ? Number(ctx.config.count) : list.length
        return { list: list.slice(start, start + count) }
      }
      case 'pluck': {
        if (!field) throw new NodeRunError('pluck 需要指定字段名')
        return { list: list.map(item => (item as any)?.[field]) }
      }
      case 'unique': {
        const seen = new Set<string>()
        return { list: list.filter(item => {
          const key = JSON.stringify(field ? (item as any)?.[field] : item)
          if (seen.has(key)) return false
          seen.add(key)
          return true
        }) }
      }
      case 'length':
        return { count: list.length }
    }
  }
}

// 数据源支持 {{引用}}（含子路径）；纯下标串也允许（整个串恰为一个引用时保原始类型）
const interpolateSource = (raw: unknown, vars: Record<string, any>): any =>
  typeof raw === 'string' ? interpolateValue(raw, { scope: vars }) : raw
