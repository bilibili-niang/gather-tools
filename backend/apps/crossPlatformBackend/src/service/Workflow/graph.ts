/**
 * 工作流图校验与拓扑排序（2026-10-19 S3）
 * 与执行解耦：controller 保存/运行前调 validateGraph，引擎执行前调 topoSort。
 */
import { BusinessError } from '@behind/utils'
import type { WorkflowEdgeConfig, WorkflowNodeConfig } from '@/schema/workflow/WorkflowDefinition'
import { requireExecutor } from './nodeRegistry'

export interface GraphCheck {
  nodes: WorkflowNodeConfig[]
  /** 邻接表：nodeId → 下游 nodeId 列表 */
  adj: Map<string, string[]>
  /** 入度表 */
  inDegree: Map<string, number>
  startId: string
}

/** 图校验：唯一 start、边端点存在、节点类型已注册、无环。问题以 BusinessError 列表抛出 */
export const validateGraph = (nodes: WorkflowNodeConfig[], edges: WorkflowEdgeConfig[]): GraphCheck => {
  const problems: string[] = []
  const nodeIds = new Set(nodes.map(n => n.id))
  const starts = nodes.filter(n => n.type === 'start')
  if (starts.length !== 1) problems.push(`必须有且仅有一个「开始」节点（当前 ${starts.length} 个）`)
  for (const node of nodes) {
    try {
      requireExecutor(node.type)
    } catch {
      problems.push(`节点「${node.id}」类型未注册：${node.type}`)
    }
  }
  const adj = new Map<string, string[]>()
  const inDegree = new Map<string, number>()
  for (const n of nodes) {
    adj.set(n.id, [])
    inDegree.set(n.id, 0)
  }
  for (const edge of edges) {
    if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) {
      problems.push(`连线 ${edge.id} 端点不存在（${edge.source} → ${edge.target}）`)
      continue
    }
    adj.get(edge.source)!.push(edge.target)
    inDegree.set(edge.target, (inDegree.get(edge.target) || 0) + 1)
  }
  // LLM 节点通道可留空=跟随默认供应商（2026-11-09 起 provider 迁 DB 配置化）；运行期执行器按需回退默认
  if (problems.length) throw new BusinessError(`工作流校验失败：${problems.join('；')}`)
  // Kahn 判环
  const degree = new Map(inDegree)
  const queue = nodes.filter(n => (degree.get(n.id) || 0) === 0).map(n => n.id)
  let visited = 0
  while (queue.length) {
    const cur = queue.shift()!
    visited++
    for (const next of adj.get(cur) || []) {
      const d = (degree.get(next) || 0) - 1
      degree.set(next, d)
      if (d === 0) queue.push(next)
    }
  }
  if (visited !== nodes.length) {
    const cyclic = nodes.filter(n => (degree.get(n.id) || 0) > 0).map(n => n.id)
    throw new BusinessError(`工作流存在环，成环节点：${cyclic.join('、')}`)
  }
  return { nodes, adj, inDegree, startId: starts[0].id }
}

/** 拓扑序（Kahn）；前提已过 validateGraph */
export const topoSort = (check: GraphCheck): string[] => {
  const degree = new Map(check.inDegree)
  const queue = check.nodes.filter(n => (degree.get(n.id) || 0) === 0).map(n => n.id)
  const order: string[] = []
  while (queue.length) {
    const cur = queue.shift()!
    order.push(cur)
    for (const next of check.adj.get(cur) || []) {
      const d = (degree.get(next) || 0) - 1
      degree.set(next, d)
      if (d === 0) queue.push(next)
    }
  }
  return order
}
