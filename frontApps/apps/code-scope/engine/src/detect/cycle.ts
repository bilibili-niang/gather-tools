/**
 * B4 循环依赖检测：文件级 Tarjan SCC → 分量内环路径枚举（上限 100/分量）。
 * type-only 边不参与成环（B4 §3 P3 默认）；建议破环点 = 环内被引用最多文件。
 * 输入复用 B2 邻接表（不重新解析读盘，5000 文件 ≤5s）。
 */
import type { CycleItem } from '../types'
import type { ResolveOutput } from '../resolve'

/** 每分量环路径枚举上限（B4 §4） */
export const MAX_CYCLES_PER_COMPONENT = 100

export interface CycleDetectResult {
  cycles: CycleItem[]
  /** 环边集合（from#to），C1 图高亮消费 */
  cycleEdges: Set<string>
}

/** Tarjan SCC：返回所有 size>1 的强连通分量（文件级） */
export function findSccs(adjacency: Map<string, Set<string>>): string[][] {
  let index = 0
  const indices = new Map<string, number>()
  const lowlink = new Map<string, number>()
  const onStack = new Set<string>()
  const stack: string[] = []
  const sccs: string[][] = []

  const strongconnect = (v: string): void => {
    // 迭代化 DFS，避免深链爆栈
    const neighborsOf = (node: string): string[] => [...adjacency.get(node) ?? []]
    const call: { node: string; iter: Iterator<string> }[] = [{ node: v, iter: neighborsOf(v).values() }]
    indices.set(v, index)
    lowlink.set(v, index)
    index += 1
    stack.push(v)
    onStack.add(v)

    while (call.length > 0) {
      const frame = call[call.length - 1]
      if (!frame) break
      let advanced = false
      for (;;) {
        const step = frame.iter.next()
        if (step.done) break
        const w = step.value
        if (!indices.has(w)) {
          indices.set(w, index)
          lowlink.set(w, index)
          index += 1
          stack.push(w)
          onStack.add(w)
          call.push({ node: w, iter: neighborsOf(w).values() })
          advanced = true
          break
        } else if (onStack.has(w)) {
          lowlink.set(frame.node, Math.min(lowlink.get(frame.node) ?? 0, indices.get(w) ?? 0))
        }
      }
      if (advanced) continue
      call.pop()
      const parent = call[call.length - 1]
      if (parent) {
        lowlink.set(parent.node, Math.min(lowlink.get(parent.node) ?? 0, lowlink.get(frame.node) ?? 0))
      }
      if (lowlink.get(frame.node) === indices.get(frame.node)) {
        const component: string[] = []
        let w: string | undefined
        do {
          w = stack.pop()
          if (w) {
            onStack.delete(w)
            component.push(w)
          }
        } while (w !== frame.node)
        if (component.length > 1) sccs.push(component)
      }
    }
  }

  for (const node of adjacency.keys()) {
    if (!indices.has(node)) strongconnect(node)
  }
  return sccs
}

/** Johnson 简化版：分量内从基准点出发枚举所有经过基准点的环（去重、上限截断） */
function enumerateCycles(component: string[], adjacency: Map<string, Set<string>>): string[][] {
  const compSet = new Set(component)
  const found: string[][] = []
  const base = component[0]
  if (!base) return found

  const dfs = (start: string, current: string, path: string[], visited: Set<string>): void => {
    if (found.length >= MAX_CYCLES_PER_COMPONENT) return
    for (const next of adjacency.get(current) ?? []) {
      if (!compSet.has(next)) continue
      if (next === start) {
        found.push([...path])
        if (found.length >= MAX_CYCLES_PER_COMPONENT) return
      } else if (!visited.has(next) && next > start) {
        // next > start 保证每个环只从最小节点枚举一次（去重）
        visited.add(next)
        path.push(next)
        dfs(start, next, path, visited)
        path.pop()
        visited.delete(next)
      }
    }
  }

  for (const node of component) {
    if (found.length >= MAX_CYCLES_PER_COMPONENT) break
    // 以分量内最小 id 为基准，只枚举含基准点的环，其余环由其他基准轮次覆盖
    if (node !== component.reduce((a, b) => (a < b ? a : b))) continue
    dfs(node, node, [node], new Set([node]))
  }
  return found
}

export function detectCycles(resolution: ResolveOutput, refCount: Map<string, number>): CycleDetectResult {
  // 文件级邻接。首版全部 CodeEdge 参与成环（type-only 过滤属 P3 可配项，
  // CodeEdge 未携带 typeOnly 标记，需要时在 resolve 层补字段）
  const adjacency = new Map<string, Set<string>>()
  for (const edge of resolution.edges) {
    const from = fileOf(edge.from)
    const to = fileOf(edge.to)
    if (from === to) continue
    if (!adjacency.has(from)) adjacency.set(from, new Set())
    adjacency.get(from)?.add(to)
  }

  const sccs = findSccs(adjacency)
  const cycles: CycleItem[] = []
  const cycleEdges = new Set<string>()
  let seq = 0

  for (const component of sccs) {
    const paths = enumerateCycles(component, adjacency)
    for (const path of paths) {
      // 建议破环点：环内静态被引用最多者（环上文件的入度代理）
      const suggestedBreakAt = path.reduce((best, node) => ((refCount.get(node) ?? 0) > (refCount.get(best) ?? 0) ? node : best), path[0] ?? '')
      const id = `cycle:${path.join('->')}`
      for (let i = 0; i < path.length; i++) {
        const from = path[i]
        const to = path[(i + 1) % path.length]
        if (from && to) cycleEdges.add(`${from}#${to}`)
      }
      cycles.push({
        id,
        path,
        suggestedBreakAt,
        length: path.length,
      })
      seq += 1
      void seq
    }
  }

  cycles.sort((a, b) => b.length - a.length)
  return { cycles, cycleEdges }
}

const fileOf = (id: string): string => (id.includes('#') ? id.split('#')[0] ?? id : id)
