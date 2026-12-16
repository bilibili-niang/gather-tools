/**
 * 阶段 3 查询通道：issues/graph/file（消费 AnalyzeManager 内存态的最近分析结果）。
 * 全部经白名单注册；入参 zod 校验；file:read 有项目边界 + realpath 断言（F4 §4.3）。
 */
import { readFileSync, realpathSync } from 'node:fs'
import * as path from 'node:path'
import { ipcMain } from 'electron'
import { z } from 'zod'
import type { AnalyzeManager } from './analyzer'

const ISSUE_TYPES = ['unreferenced-file', 'unreferenced-export', 'cycle', 'clone-pair', 'unused-dep', 'missing-dep'] as const

const IssuesQuerySchema = z.object({
  type: z.enum(ISSUE_TYPES),
  level: z.enum(['confirmed', 'suspect']).optional(),
  keyword: z.string().optional(),
  page: z.number().int().min(1).default(1),
  size: z.number().int().min(1).max(100).default(20),
})

const FileReadSchema = z.object({
  projectRoot: z.string().min(1),
  filePath: z.string().min(1),
})

const NeighborhoodSchema = z.object({
  symbolId: z.string().min(1),
  direction: z.enum(['refs', 'refBy']),
  depth: z.union([z.literal(1), z.literal(2)]),
})

/** 文件级图聚合投影（C1 §6：kind 合并 + 权重映射；>2000 节点按一级目录聚合防卡死） */
function buildFileGraph(
  files: Record<string, { reachability: string }>,
  edges: { from: string; to: string; kind: string }[],
) {
  const fileOf = (id: string) => (id.includes("#") ? id.split("#")[0] ?? id : id)
  const AGGREGATE_THRESHOLD = 2000

  // 大图降级：节点聚合为目录（C1 §4.1 degraded 模式）
  if (Object.keys(files).length > AGGREGATE_THRESHOLD) {
    const dirOf = (p: string): string => {
      const parts = p.split('/')
      return parts.length > 1 ? parts.slice(0, -1).join('/') : '(root)'
    }
    const dirAgg = new Map<string, { total: number; unreachable: number; suspect: number }>()
    for (const [p, node] of Object.entries(files)) {
      const dir = dirOf(p)
      const agg = dirAgg.get(dir) ?? { total: 0, unreachable: 0, suspect: 0 }
      agg.total += 1
      if (node.reachability === 'unreachable') agg.unreachable += 1
      else if (node.reachability === 'unreachable-but-dynamic-ref') agg.suspect += 1
      dirAgg.set(dir, agg)
    }
    const nodes = [...dirAgg.entries()].map(([dir, agg]) => ({
      id: `dir:${dir}`,
      label: `${dir.split('/').pop()} (${agg.total})`,
      dir,
      reachability: agg.unreachable > 0 ? 'unreachable' : agg.suspect > 0 ? 'unreachable-but-dynamic-ref' : 'reachable',
    }))
    const dirEdges = new Map<string, number>()
    for (const edge of edges) {
      const fromDir = dirOf(fileOf(edge.from)) ?? '(root)'
      const toDir = dirOf(fileOf(edge.to)) ?? '(root)'
      if (fromDir === toDir) continue
      const key = `${fromDir}\u0000${toDir}`
      dirEdges.set(key, (dirEdges.get(key) ?? 0) + 1)
    }
    const graphEdges = [...dirEdges.entries()].map(([key, w]) => {
      const [source, target] = key.split('\u0000')
      return { source: `dir:${source}`, target: `dir:${target}`, weight: w }
    })
    return { nodes, edges: graphEdges, aggregated: true }
  }

  const nodes = Object.keys(files).map((p) => {
    const name = p.split('/').pop() ?? p
    const dir = p.includes('/') ? p.split('/').slice(0, -1).join('/') : '(root)'
    return { id: p, label: name, dir, reachability: files[p]?.reachability ?? 'reachable' }
  })
  const weight = new Map<string, number>()
  for (const edge of edges) {
    const from = fileOf(edge.from)
    const to = fileOf(edge.to)
    if (from === to) continue
    const key = `${from}\u0000${to}`
    weight.set(key, (weight.get(key) ?? 0) + 1)
  }
  const graphEdges = [...weight.entries()].map(([key, w]) => {
    const [source, target] = key.split('\u0000')
    return { source, target, weight: w }
  })
  return { nodes, edges: graphEdges, aggregated: false }
}

export function registerQueryIpc(deps: {
  getAnalyzer: () => AnalyzeManager & { lastResult: unknown; lastProjectRoot: string | null }
  getProjectRoot: () => string | null
  readIssueMarks?: (projectRoot: string) => Record<string, { status?: string }> | undefined
}): void {
  const requireResult = () => {
    const result = deps.getAnalyzer().lastResult as {
      index: {
        version: string
        files: Record<string, { reachability: string }>
        symbols: Record<
          string,
          {
            id: string
            name: string
            kind: string
            filePath: string
            line: number
            isExported: boolean
            refCount: number
            dynamicRefCount: number
          }
        >
        edges: { from: string; to: string; kind: string }[]
        cycles?: { id: string; path: string[]; suggestedBreakAt: string; length: number }[]
        cycleEdges?: string[]
        clones?: { id: string; a: { filePath: string; startLine: number; endLine: number }; b: { filePath: string; startLine: number; endLine: number }; lines: number; similarity: number; tokens: number }[]
        deps?: { unused: unknown[]; missing: unknown[]; appliedRules: string[] }
      }
      issues: { id: string; kind: string; level: string; reason: string; name: string; filePath: string; position?: { line: number; character: number }; refCount: number; dynamicRefCount: number; dynamicRefs: unknown[] }[]
    } | null
    if (!result) throw new Error('no analysis result')
    return result
  }

  // ---------- issues:summary（D1 卡片） ----------
  ipcMain.handle('issues:summary', () => {
    const result = requireResult()
    const categories = ISSUE_TYPES.map((type) => {
      const list = result.issues.filter((i) => i.kind === type)
      return {
        type,
        total: list.length,
        confirmed: list.filter((i) => i.level === 'confirmed').length,
        suspect: list.filter((i) => i.level === 'suspect').length,
        enabled: true,
      }
    })
    return { indexVersion: result.index.version, stale: false, categories }
  })

  // ---------- issues:query（D2 明细分页；D4 白名单默认隐藏，includeGoverned=true 时可见） ----------
  ipcMain.handle('issues:query', (_e, raw: unknown) => {
    const req = IssuesQuerySchema.extend({ includeGoverned: z.boolean().optional() }).parse(raw)
    const result = requireResult()
    // D4 治理标记（白名单/误报默认隐藏）
    let governed: Record<string, { status?: string }> = {}
    try {
      const projectRoot = deps.getProjectRoot()
      if (projectRoot) {
        const marks = deps.readIssueMarks?.(projectRoot)
        if (marks) governed = marks
      }
    } catch { /* 治理读取失败不影响清单 */ }
    const index = result.index as {
      cycles?: { id: string; path: string[]; suggestedBreakAt: string; length: number }[]
      clones?: { id: string; a: { filePath: string; startLine: number; endLine: number }; b: { filePath: string; startLine: number; endLine: number }; lines: number; similarity: number; tokens: number }[]
      deps?: { unused: { id: string; name: string; version?: string; section: string }[]; missing: { id: string; name: string; section: string; refs: { filePath: string }[] }[] }
    }
    let list: { id: string; kind: string; level: string; reason: string; name: string; filePath: string; refCount: number; dynamicRefCount: number; dynamicRefs: unknown[]; path?: string[]; suggestedBreakAt?: string; pair?: unknown }[] = [...result.issues]
    // B4/B5/B6 三类归一化（issues 统一出口，D2 表格零特判）
    if (req.type === 'cycle') {
      list = (index.cycles ?? []).map((c) => ({
        id: c.id, kind: 'cycle', level: 'confirmed', name: `${c.length} 节点环`, filePath: c.suggestedBreakAt,
        reason: `${c.path.join(' → ')}（建议先解 ${c.suggestedBreakAt}）`, refCount: c.length, dynamicRefCount: 0, dynamicRefs: [],
        path: c.path, suggestedBreakAt: c.suggestedBreakAt,
      }))
    } else if (req.type === 'clone-pair') {
      list = (index.clones ?? []).map((c) => ({
        id: c.id, kind: 'clone-pair', level: 'suspect', name: `${c.a.filePath.split('/').pop()} ↔ ${c.b.filePath.split('/').pop()}`,
        filePath: c.a.filePath, reason: `${c.lines} 行相似度 ${Math.round(c.similarity * 100)}%（${c.a.startLine}~${c.a.endLine} ↔ ${c.b.startLine}~${c.b.endLine}）`,
        refCount: 0, dynamicRefCount: 0, dynamicRefs: [], pair: c,
      }))
    } else if (req.type === 'unused-dep' || req.type === 'missing-dep') {
      const deps = index.deps ?? { unused: [], missing: [] }
      const rows = (req.type === 'unused-dep' ? deps.unused : deps.missing) as { id: string; name: string; section: string; refs: { filePath: string }[] }[]
      list = rows.map((d) => ({
        id: d.id, kind: req.type, level: req.type === 'missing-dep' ? 'suspect' : 'confirmed',
        name: d.name, filePath: 'package.json',
        reason: req.type === 'unused-dep'
          ? `声明于 ${d.section} 但全项目零引用`
          : `代码引用但未声明于 package.json（${d.refs.length} 处引用）`,
        refCount: d.refs.length, dynamicRefCount: 0, dynamicRefs: [],
      }))
    }
    // D4：白名单/误报默认隐藏（includeGoverned 时保留并附 governance 字段）
    if (!req.includeGoverned) {
      list = list.filter((i) => {
        const mark = governed[i.id]?.status
        return mark !== 'whitelisted' && mark !== 'false-positive'
      })
    }
    list = list.map((i) => ({ ...i, governance: governed[i.id]?.status ?? 'unprocessed' }))
    if (req.level) list = list.filter((i) => i.level === req.level)
    if (req.keyword) {
      const kw = req.keyword.toLowerCase()
      list = list.filter((i) => i.name.toLowerCase().includes(kw) || i.filePath.toLowerCase().includes(kw))
    }
    const total = list.length
    const start = (req.page - 1) * req.size
    const dirs = [...new Set(list.map((i) => i.filePath.split('/')[0]))]
    return {
      records: list.slice(start, start + req.size),
      total,
      page: req.page,
      size: req.size,
      dirOptions: dirs,
    }
  })

  // ---------- graph:query（C1 文件级图，kind 合并 + 权重；B4 环边标记） ----------
  ipcMain.handle('graph:query', () => {
    const result = requireResult()
    const graph = buildFileGraph(result.index.files, result.index.edges)
    const cycleEdges = (result.index as { cycleEdges?: string[] }).cycleEdges ?? []
    return { ...graph, cycleEdges }
  })

  // ---------- cycles:query（B4 §6：环列表 + 环边集合） ----------
  ipcMain.handle('cycles:query', () => {
    const result = requireResult()
    const index = result.index as { cycles?: { id: string; path: string[]; suggestedBreakAt: string; length: number }[]; cycleEdges?: string[] }
    return { cycles: index.cycles ?? [], cycleEdges: index.cycleEdges ?? [] }
  })

  // ---------- clones:query（B5 §6：克隆对分页） ----------
  ipcMain.handle('clones:query', (_e, raw: unknown) => {
    const req = IssuesQuerySchema.parse({ type: 'clone-pair', ...(raw as Record<string, unknown>) })
    const result = requireResult()
    const index = result.index as { clones?: { id: string; a: { filePath: string; startLine: number; endLine: number }; b: { filePath: string; startLine: number; endLine: number }; lines: number; similarity: number; tokens: number }[] }
    let list = index.clones ?? []
    if (req.keyword) {
      const kw = req.keyword.toLowerCase()
      list = list.filter((c) => c.a.filePath.toLowerCase().includes(kw) || c.b.filePath.toLowerCase().includes(kw))
    }
    const total = list.length
    const start = (req.page - 1) * req.size
    return { records: list.slice(start, start + req.size), total, page: req.page, size: req.size }
  })

  // ---------- deps:query（B6 §6：依赖健康两类） ----------
  ipcMain.handle('deps:query', () => {
    const result = requireResult()
    const index = result.index as { deps?: { unused: unknown[]; missing: unknown[]; appliedRules: string[] } }
    const deps = index.deps ?? { unused: [], missing: [], appliedRules: [] }
    return deps
  })

  // ---------- file:read（D3；F4 白名单 + realpath 越界断言） ----------
  ipcMain.handle('file:read', async (_e, raw: unknown) => {
    const req = FileReadSchema.parse(raw)
    const projectRoot = deps.getProjectRoot() ?? req.projectRoot
    const rootReal = realpathSync(projectRoot)
    const resolved = path.resolve(projectRoot, req.filePath)
    const targetReal = realpathSync(resolved)
    if (!targetReal.startsWith(rootReal)) throw new Error('path outside project')
    const content = readFileSync(targetReal, 'utf8')
    return { content, lines: content.split('\n').length }
  })

  // ---------- refs:query（B2 §6；D3 引用位置列表） ----------
  ipcMain.handle('refs:query', (_e, raw: { targetId?: string } = {}) => {
    const result = requireResult()
    const target = raw.targetId
    if (!target) return { records: [] }
    const fileOf = (id: string) => (id.includes("#") ? id.split("#")[0] ?? id : id)
    const records = result.index.edges
      .filter((e) => e.to === target)
      .map((e) => ({ from: e.from, to: e.to, kind: e.kind, fromFile: fileOf(e.from) }))
    return { records }
  })

  // ---------- graph:symbols（C2 §4.1：文件内顶层符号） ----------
  ipcMain.handle('graph:symbols', (_e, raw: { filePath?: string } = {}) => {
    const result = requireResult()
    const filePath = raw.filePath
    if (!filePath) return { symbols: [] }
    const symbols = Object.values(result.index.symbols)
      .filter((s) => s.filePath === filePath)
      .map((s) => ({
        id: s.id,
        name: s.name,
        kind: s.kind as string,
        isExported: s.isExported,
        refCount: s.refCount,
        dynamicRefCount: s.dynamicRefCount,
        inDegree: 0,
        outDegree: 0,
        line: s.line,
        reachability: result.index.files[s.filePath]?.reachability ?? 'reachable',
      }))
    for (const edge of result.index.edges) {
      const from = symbols.find((s) => s.id === edge.from)
      const to = symbols.find((s) => s.id === edge.to)
      if (from) from.outDegree += 1
      if (to) to.inDegree += 1
    }
    return { symbols }
  })

  // ---------- graph:neighborhood（C2 §4.2：单符号邻域径向展开，1~2 跳） ----------
  ipcMain.handle('graph:neighborhood', (_e, raw: unknown) => {
    const req = NeighborhoodSchema.parse(raw)
    const result = requireResult()
    const center = result.index.symbols[req.symbolId]
    if (!center) return { center: null, nodes: [], edges: [], truncated: false }
    const fileOf = (id: string) => (id.includes("#") ? id.split("#")[0] ?? id : id)

    const level1Ids = new Set<string>()
    const level1Edges = result.index.edges.filter((e) =>
      req.direction === 'refBy' ? e.to === req.symbolId : e.from === req.symbolId,
    )
    for (const e of level1Edges) level1Ids.add(req.direction === 'refBy' ? e.from : e.to)

    // 2 跳：从 1 跳节点继续扩展；节点数上限 300（C2 §4.2）
    const level2Ids = new Set<string>()
    if (req.depth === 2) {
      for (const id of level1Ids) {
        for (const e of result.index.edges) {
          if (req.direction === 'refBy' ? e.to === id : e.from === id) {
            const other = req.direction === 'refBy' ? e.from : e.to
            if (other !== req.symbolId && !level1Ids.has(other)) level2Ids.add(other)
          }
        }
      }
    }
    const truncated = level1Ids.size + level2Ids.size > 300
    const toSymbolRef = (id: string, level: 1 | 2) => {
      const s = result.index.symbols[id]
      return s
        ? {
            id: s.id,
            name: s.name,
            kind: s.kind as string,
            isExported: s.isExported,
            filePath: s.filePath,
            line: s.line,
            level,
            reachability: result.index.files[s.filePath]?.reachability ?? 'reachable',
          }
        : null
    }
    const nodes: NonNullable<ReturnType<typeof toSymbolRef>>[] = []
    for (const id of level1Ids) {
      const n = toSymbolRef(id, 1)
      if (n) nodes.push(n)
    }
    for (const id of level2Ids) {
      const n = toSymbolRef(id, 2)
      if (n) nodes.push(n)
    }
    nodes.sort((a, b) => (a.level - b.level) || b.isExported.toString().localeCompare(a.isExported.toString()))
    if (truncated) nodes.length = Math.min(nodes.length, 300)

    const keptIds = new Set(nodes.map((n) => n.id))
    const edges = result.index.edges
      .filter((e) => {
        if (req.direction === 'refBy' ? e.to !== req.symbolId : e.from !== req.symbolId) return false
        const other = req.direction === 'refBy' ? e.from : e.to
        return keptIds.has(other)
      })
      .map((e) => ({ source: e.from, target: e.to, kind: e.kind as string }))

    return {
      center: {
        id: center.id,
        name: center.name,
        kind: center.kind as string,
        isExported: center.isExported,
        filePath: center.filePath,
        line: center.line,
        level: 0 as const,
        reachability: result.index.files[center.filePath]?.reachability ?? 'reachable',
      },
      nodes,
      edges,
      truncated,
      fileOf: fileOf(center.filePath),
    }
  })
}
