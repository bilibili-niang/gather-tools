/**
 * B3 未引用检测：入口 BFS 可达性 + 符号引用计数 → 档位判定。
 * 档位表（B3 §7）：不可达+无动态=确定 / 不可达+有动态=疑似 /
 * 导出 refCount=0+无动态=确定 / refCount=0+有动态=疑似 / 可达文件仅产出导出级条目。
 */
import type {
  DynamicRef,
  ExtractResult,
  IssueItem,
  IssueKind,
  IssueLevel,
} from '../types'
import type { ResolveOutput } from '../resolve'

export interface DetectInput {
  files: Map<string, { content: string; extract: ExtractResult }>
  resolution: ResolveOutput
  entries: string[]
}

const fileOf = (id: string): string => (id.includes('#') ? id.split('#')[0] ?? id : id)

/** 跨文件穿透后的文件级动态命中集合（B3 §7「不可达但有动态引用命中」） */
function aggregate(input: DetectInput) {
  const { resolution, entries } = input
  const entrySet = new Set(entries)

  // 文件级邻接（边 from 可能为符号 id → 取文件部分；to 同理）
  const adjacency = new Map<string, Set<string>>()
  const refCount = new Map<string, number>() // 符号 id / 文件路径 → 静态引用计数
  for (const edge of resolution.edges) {
    const fromFile = fileOf(edge.from)
    const toFile = fileOf(edge.to)
    if (!adjacency.has(fromFile)) adjacency.set(fromFile, new Set())
    adjacency.get(fromFile)?.add(toFile)
    if (edge.to.includes('#')) {
      refCount.set(edge.to, (refCount.get(edge.to) ?? 0) + 1)
    } else {
      // 文件级边：目标文件的整体活性证据（不抵消符号级零引用判定）
      refCount.set(edge.to, refCount.get(edge.to) ?? 0)
    }
  }

  const dynamicRefCount = new Map<string, number>()
  const dynamicRefsById = new Map<string, DynamicRef[]>()
  for (const d of resolution.dynamicRefs) {
    const target = d.targetId
    if (!target) continue
    dynamicRefCount.set(target, (dynamicRefCount.get(target) ?? 0) + 1)
    const list = dynamicRefsById.get(target) ?? []
    list.push({ filePath: d.filePath, position: d.position, snippet: d.snippet })
    dynamicRefsById.set(target, list)
    // 文件级动态命中（目标文件即使符号零引用也不升确定）
    const targetFile = fileOf(target)
    dynamicRefCount.set(targetFile, (dynamicRefCount.get(targetFile) ?? 0) + 1)
    const fileList = dynamicRefsById.get(targetFile) ?? []
    fileList.push({ filePath: d.filePath, position: d.position, snippet: d.snippet })
    dynamicRefsById.set(targetFile, fileList)
  }

  return { entrySet, adjacency, refCount, dynamicRefCount, dynamicRefsById }
}

/** 入口 BFS 可达性 */
function reachableFrom(entries: Iterable<string>, adjacency: Map<string, Set<string>>): Set<string> {
  const seen = new Set<string>()
  const queue = [...entries]
  while (queue.length > 0) {
    const cur = queue.pop()
    if (!cur || seen.has(cur)) continue
    seen.add(cur)
    for (const next of adjacency.get(cur) ?? []) {
      if (!seen.has(next)) queue.push(next)
    }
  }
  return seen
}

export function detectIssues(input: DetectInput): IssueItem[] {
  const { files, resolution, entries } = input
  const { entrySet, adjacency, refCount, dynamicRefCount, dynamicRefsById } = aggregate(input)
  const reachable = reachableFrom(entries, adjacency)

  const issues: IssueItem[] = []
  const hasEntries = entries.length > 0

  const baseItem = (
    kind: IssueKind,
    level: IssueLevel,
    reason: string,
    id: string,
    name: string,
    filePath: string,
    refCountValue: number,
    dynamicRefCountValue: number,
    position?: { line: number; character: number },
  ): IssueItem => ({
    id,
    kind,
    level,
    reason,
    name,
    filePath,
    position,
    refCount: refCountValue,
    dynamicRefCount: dynamicRefCountValue,
    dynamicRefs: dynamicRefsById.get(id) ?? [],
    governance: 'unprocessed',
  })

  for (const [file, { extract }] of files) {
    // B1 §8：语法错误文件跳过判定
    if (extract.parseError) continue
    // .d.ts/ambient 不参与未引用判定（B1 §7 R8）
    if (extract.ambient) continue
    // 纯模板组件：无导出语义，文件级照判
    const isEntry = entrySet.has(file)
    const fileDynamic = dynamicRefCount.get(file) ?? 0
    const fileReachable = reachable.has(file) || isEntry

    // 文件级判定（入口永不进清单）
    if (!isEntry) {
      // B3 §8：入口为空时整体低可信度，文件级也不产生确定档
      if (!fileReachable && fileDynamic === 0 && hasEntries) {
        issues.push(
          baseItem('unreferenced-file', 'confirmed', '入口可达性分析不可达', file, file, file, 0, 0),
        )
      } else if (!fileReachable || !hasEntries) {
        issues.push(
          baseItem(
            'unreferenced-file',
            'suspect',
            hasEntries ? '不可达但存在动态引用命中，处理前请人工确认' : '未发现入口，无法进行可达性分析，结论按疑似处理',
            file,
            file,
            file,
            0,
            fileDynamic,
          ),
        )
      }
    }

    // 导出级判定：文件可达但导出零引用 → 仅导出级清单（B3 §7 末行）
    for (const symbol of extract.symbols) {
      if (!symbol.isExported) continue // 未导出符号仅供 C2 下钻，不参与 B3
      if (symbol.name === 'default') {
        // default 与文件活性绑定：文件可达即视为被引用
        if (fileReachable) continue
      }
      const symRef = refCount.get(symbol.id) ?? 0
      const symDyn = dynamicRefCount.get(symbol.id) ?? 0
      if (symRef > 0) continue
      const level: IssueLevel = symDyn > 0 ? 'suspect' : 'confirmed'
      // 入口文件内的导出若可达使用（模板/SFC 导出语义）已由 isExported 表达
      if (level === 'confirmed' && !hasEntries) {
        // B3 §8：入口为空时整体低可信度，不产生确定档
        issues.push(
          baseItem(
            'unreferenced-export',
            'suspect',
            '未发现入口，无法进行可达性分析，结论按疑似处理',
            symbol.id,
            symbol.name,
            file,
            symRef,
            symDyn,
            { line: symbol.line, character: 0 },
          ),
        )
        continue
      }
      issues.push(
        baseItem(
          'unreferenced-export',
          level,
          level === 'confirmed'
            ? '项目内静态引用计数为零，且无动态引用命中（基于静态分析）'
            : '静态引用为零，但存在动态引用命中，请结合引用证据人工确认',
          symbol.id,
          symbol.name,
          file,
          symRef,
          symDyn,
          { line: symbol.line, character: 0 },
        ),
      )
    }

    void fileDynamic
    void fileReachable
    void resolution
  }

  return issues
}
