/**
 * 引擎流水线：A2 扫描 → B1 提取 → B2 解析 → B3 判定 → A3 落盘（五阶段）。
 * 引擎唯一对外入口（CLI 与 worker 共用），不知道 Electron 的存在。
 */
import { existsSync, readFileSync } from 'node:fs'
import { ts } from 'ts-morph'
import { readFile, stat, mkdir, writeFile, rename } from 'node:fs/promises'
import * as path from 'node:path'
import { createHash } from 'node:crypto'
import {
  ANALYZER_VERSION,
  INDEX_VERSION,
  type AnalyzeProgress,
  type AnalyzeStage,
  type AnalyzeStats,
  type CodeEdge,
  type CodeIndex,
  type DynamicRef,
  type ExtractResult,
  type FileNode,
  type IssueItem,
  type SymbolNode,
  type SourceFile,
} from './types'
import { expandScope } from './scan'
import { extractFromContent } from './extract'
import { buildEdges } from './resolve'
import { detectIssues } from './detect'
import { detectCycles } from './detect/cycle'
import { detectClones } from './detect/clone'
import { detectDepHealth } from './detect/depHealth'

export type { AnalyzeProgress } from './types'

export interface AnalyzeOptions {
  /** 默认 true（A2 §4.3） */
  respectGitignore?: boolean
  customExclude?: string[]
  customInclude?: string[]
  /** 手动入口（P4 补充）；缺省自动发现 */
  entries?: string[]
  /** <root>/.codescope 索引落盘（默认 true；CLI --no-persist 可关） */
  persist?: boolean
  /** F10 性能分级：auto（按文件数）/ 0（L0 全量）/ 1（L1 聚合+降级）/ 2（L2 禁图禁环禁克隆） */
  perfMode?: 'auto' | 0 | 1 | 2
  onProgress?: (progress: AnalyzeProgress) => void
}

export interface AnalyzeResult {
  index: CodeIndex
  issues: IssueItem[]
  stats: AnalyzeStats
}

/** A1 最小版入口自动发现：package.json main/bin/module + 惯例入口文件 */
export function discoverEntries(root: string, files: SourceFile[]): string[] {
  const fileSet = new Set(files.map((f) => f.path))
  const found = new Set<string>()
  let pkg: { main?: string; bin?: string | Record<string, string>; module?: string } | null = null
  try {
    pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))
  } catch {
    pkg = null
  }
  // 工具配置文件是工具链消费的"入口"（knip config entry 同款思路），
  // 不进它们会让所有配置文件误报为未引用
  const configEntries = files
    .map((f) => f.path)
    .filter((p) => /(^|\/)[^.]*\.config\.(ts|js|mjs|cjs|mts)$/.test(p) || /(^|\/)\.eslintrc\.cjs$/.test(p))

  const candidates: string[] = []
  if (pkg) {
    if (pkg.main) candidates.push(pkg.main)
    if (pkg.module) candidates.push(pkg.module)
    if (typeof pkg.bin === 'string') candidates.push(pkg.bin)
    else if (pkg.bin) candidates.push(...Object.values(pkg.bin))
  }
  candidates.push(
    'index.ts', 'index.js', 'src/index.ts', 'src/index.js',
    'src/main.ts', 'src/main.tsx', 'src/main.js',
  )
  for (const candidate of candidates) {
    const normalized = toPosix(candidate).replace(/^\.\//, '')
    // package.json 字段可能带 ./ 前缀或编译产物扩展名；逐级试探近似命中
    for (const suffix of ['', '.ts', '.tsx', '.js']) {
      const probe = `${normalized}${suffix}`
      if (fileSet.has(probe)) {
        found.add(probe)
        break
      }
    }
  }
  for (const p of configEntries) found.add(p)
  return [...found]
}

const toPosix = (p: string) => p.split(path.sep).join('/')

/**
 * A1 最小版别名收集：tsconfig paths（含 extends 链）→ B2 别名表。
 * vite.config 的 alias 首版不解析（B2 §9：解析失败计入未解析统计）。
 */
export function loadAliases(root: string): Record<string, string> {
  const aliases: Record<string, string> = {}
  const readPaths = (configPath: string): void => {
    try {
      const configFile = ts.readConfigFile(configPath, (p) => readFileSync(p, 'utf8'))
      if (configFile.error) return
      const options = (configFile.config.compilerOptions ?? {}) as {
        baseUrl?: string
        paths?: Record<string, string[]>
      }
      const baseDir = toPosix(options.baseUrl?.replace(/^\.\//, '') ?? '.')
      for (const [key, targets] of Object.entries(options.paths ?? {})) {
        const target = targets[0]
        if (!target) continue
        // '@/*' → '@/'；值 './src/*' → 'src'（相对该 tsconfig 的 baseUrl）
        const aliasKey = key.replace(/\*$/, '').replace(/\/$/, '')
        const targetDir = toPosix(target).replace(/\*$/, '').replace(/^\.\//, '').replace(/\/$/, '')
        aliases[aliasKey] = path.posix.join(baseDir, targetDir)
      }
    } catch {
      // 单个配置不可读 → 跳过
    }
  }

  readPaths(path.join(root, 'tsconfig.json'))
  // project references（tsconfig.app.json 等承载 paths 的子配置）
  try {
    const configFile = ts.readConfigFile(path.join(root, 'tsconfig.json'), (p) => readFileSync(p, 'utf8'))
    const refs = (configFile.config?.references ?? []) as { path: string }[]
    for (const ref of refs) {
      const refPath = ref.path.endsWith('.json') ? ref.path : `${ref.path}.json`
      readPaths(path.posix.join(toPosix(root), toPosix(refPath)))
    }
  } catch {
    // 忽略
  }
  return aliases
}

/** 五阶段进度发射辅助 */
class ProgressReporter {
  private current = 0
  constructor(private readonly emit: ((p: AnalyzeProgress) => void) | undefined) {}
  tick(stage: AnalyzeStage, total: number, file?: string): void {
    this.current += 1
    this.emit?.({ stage, current: this.current, total, file })
  }
  reset(): void {
    this.current = 0
  }
}

const hashContent = (content: string) =>
  createHash('sha256').update(content).digest('hex').slice(0, 16)

/** A3 增量：读取旧索引中的提取产物缓存（结构无效/版本不匹配返回空 Map，走全量） */
async function loadPreviousExtracts(projectRoot: string, enabled: boolean): Promise<Map<string, ExtractResult>> {
  const empty = new Map<string, ExtractResult>()
  if (!enabled) return empty
  try {
    const file = path.join(projectRoot, '.codescope', 'index.json')
    if (!existsSync(file)) return empty
    const raw = JSON.parse(await readFile(file, 'utf8')) as {
      version?: string
      extracts?: Record<string, ExtractResult>
    }
    if (raw.version !== INDEX_VERSION || !raw.extracts || typeof raw.extracts !== 'object') return empty
    return new Map(Object.entries(raw.extracts))
  } catch {
    return empty
  }
}

export async function analyze(projectRoot: string, options: AnalyzeOptions = {}): Promise<AnalyzeResult> {
  const emit = options.onProgress
  const report = (stage: AnalyzeStage, total: number, file?: string) => emit?.({ stage, current: 0, total, file })

  // ---- A2 扫描 ----
  const scan = await expandScope(projectRoot, {
    respectGitignore: options.respectGitignore ?? true,
    customExclude: options.customExclude ?? [],
    customInclude: options.customInclude ?? [],
  })
  // F10 性能分级（铁律：降级不静默——结果带 mode/skippedByMode 透出）
  const fileCount = scan.files.length
  const L0_MAX = 8000
  const L1_MAX = 30000
  const mode: 0 | 1 | 2 =
    options.perfMode === 0 || options.perfMode === 1 || options.perfMode === 2
      ? options.perfMode
      : fileCount <= L0_MAX
        ? 0
        : fileCount <= L1_MAX
          ? 1
          : 2
  const skippedByMode: string[] = []
  report('parse', scan.files.length)

  // ---- parse + symbols（B1 提取；A3 增量：hash 与旧索引一致 → 复用提取产物免解析） ----
  const previousExtracts = await loadPreviousExtracts(projectRoot, options.persist !== false)
  const contents = new Map<string, string>()
  const extracts = new Map<string, ExtractResult>()
  let parseErrors = 0
  let reusedFromCache = 0
  const reporter = new ProgressReporter(emit)
  for (const file of scan.files) {
    const cached = previousExtracts.get(file.path)
    // A3 增量：先以 size 粗筛（不一致必变），命中后读内容 hash 精确比对
    if (cached && !cached.parseError && file.sizeBytes >= 0) {
      try {
        const abs = path.join(projectRoot, file.path)
        const info = await stat(abs)
        if (info.size > 1024 * 1024) {
          extracts.set(file.path, { filePath: file.path, hash: 'skipped-large', symbols: [], parseError: 'file too large' })
          parseErrors += 1
          continue
        }
        const content = await readFile(abs, 'utf8')
        if (hashContent(content) === cached.hash) {
          extracts.set(file.path, cached)
          reusedFromCache += 1
          continue
        }
        contents.set(file.path, content)
      } catch {
        parseErrors += 1
        continue
      }
      continue
    }
    reporter.tick('parse', scan.files.length, file.path)
    try {
      const abs = path.join(projectRoot, file.path)
      const info = await stat(abs)
      if (info.size > 1024 * 1024) {
        // B3 §8：>1MB 跳过解析，视为不可分析
        extracts.set(file.path, { filePath: file.path, hash: 'skipped-large', symbols: [], parseError: 'file too large' })
        parseErrors += 1
        continue
      }
      contents.set(file.path, await readFile(abs, 'utf8'))
    } catch {
      parseErrors += 1
    }
  }
  for (const file of scan.files) {
    if (extracts.has(file.path)) continue // 缓存命中跳过
    const content = contents.get(file.path)
    if (content === undefined) continue
    reporter.tick('symbols', scan.files.length, file.path)
    extracts.set(file.path, extractFromContent(file.path, content))
  }
  void reusedFromCache
  reporter.reset()

  // ---- references（B2 建边） ----
  report('references', extracts.size)
  const aliases = { ...loadAliases(projectRoot) }
  const resolution = buildEdges(
    {
      files: new Map(
        [...extracts.entries()].filter(([, extract]) => !extract.parseError).map(([p, extract]) => [
          p,
          { content: contents.get(p) ?? '', extract },
        ]),
      ),
      aliases,
    },
  )

  // ---- analysis（B3 判定） ----
  report('analysis', 1)
  const entries = options.entries ?? discoverEntries(projectRoot, scan.files)
  const issues = detectIssues({ files: new Map([...extracts.entries()].map(([p, extract]) => [p, { content: '', extract }])), resolution, entries })

  // ---- B4 循环依赖 / B5 重复代码 / B6 依赖健康（复用 B2 产物，不重新解析） ----
  const refCountByFile = new Map<string, number>()
  for (const edge of resolution.edges) {
    const to = edge.to.includes('#') ? edge.to.split('#')[0] ?? edge.to : edge.to
    refCountByFile.set(to, (refCountByFile.get(to) ?? 0) + 1)
  }
  // F10：L2 禁图/禁环/禁克隆；L1 克隆 minLines 提升到 16
  const skipGraph = mode === 2
  const { cycles, cycleEdges } = skipGraph
    ? { cycles: [], cycleEdges: new Set<string>() }
    : detectCycles(resolution, refCountByFile)
  if (skipGraph) skippedByMode.push('cycle', 'graph')
  const cloneResult = skipGraph
    ? { pairs: [], truncated: false, params: { minLines: 16 } }
    : detectClones(extracts, contents, { minLines: mode === 1 ? 16 : 8 })
  if (skipGraph) skippedByMode.push('clone')
  const depHealth = detectDepHealth(projectRoot, resolution.externalRefs)

  // ---- 组装 CodeIndex ----
  const fileNodes: Record<string, FileNode> = {}
  const symbolNodes: Record<string, SymbolNode> = {}
  for (const [file, extract] of extracts) {
    if (extract.parseError) continue
    fileNodes[file] = {
      path: file,
      hash: extract.hash,
      isEntry: entries.includes(file),
      reachability: 'reachable',
      ambient: extract.ambient,
    }
    for (const symbol of extract.symbols) {
      symbolNodes[symbol.id] = {
        id: symbol.id,
        name: symbol.name,
        kind: symbol.kind,
        filePath: file,
        line: symbol.line,
        isExported: symbol.isExported,
        refCount: 0,
        dynamicRefCount: 0,
        ambient: extract.ambient,
      }
    }
  }
  // 动态引用证据落到符号/文件（dynamicRefCount）
  const dynByTarget = new Map<string, DynamicRef[]>()
  for (const d of resolution.dynamicRefs) {
    if (!d.targetId) continue
    dynByTarget.set(d.targetId, [...(dynByTarget.get(d.targetId) ?? []), d])
  }
  const graphEdges: CodeEdge[] = resolution.edges
  for (const edge of graphEdges) {
    if (edge.to.includes('#')) {
      const node = symbolNodes[edge.to]
      if (node) node.refCount += 1
    }
  }
  for (const [target, refs] of dynByTarget) {
    const node = symbolNodes[target]
    if (node) node.dynamicRefCount += refs.length
    const targetFile = target.includes('#') ? target.split('#')[0] ?? target : target
    const fileNode = fileNodes[targetFile]
    if (fileNode) fileNode.reachability = fileNode.reachability === 'reachable' ? 'reachable' : 'unreachable-but-dynamic-ref'
  }

  const index: CodeIndex = {
    version: INDEX_VERSION,
    engineVersion: ANALYZER_VERSION,
    builtAt: new Date().toISOString(),
    entries,
    files: fileNodes,
    symbols: symbolNodes,
    edges: graphEdges,
    cycles,
    cycleEdges: [...cycleEdges],
    clones: cloneResult.pairs,
    deps: depHealth,
    extracts: Object.fromEntries(extracts),
  }

  const stats: AnalyzeStats & { mode?: number; skippedByMode?: string[] } = {
    files: Object.keys(fileNodes).length,
    symbols: Object.keys(symbolNodes).length,
    edges: graphEdges.length,
    issues: {
      unreferencedFile: issues.filter((i) => i.kind === 'unreferenced-file').length,
      unreferencedExport: issues.filter((i) => i.kind === 'unreferenced-export').length,
      cycle: cycles.length,
      clonePair: cloneResult.pairs.length,
      unusedDep: depHealth.unused.length,
      missingDep: depHealth.missing.length,
    },
    skippedParse: parseErrors,
    mode,
    skippedByMode,
  }

  // ---- persist（A3：原子写） ----
  if (options.persist !== false) {
    report('persist', 1)
    const dir = path.join(projectRoot, '.codescope')
    await mkdir(dir, { recursive: true })
    const target = path.join(dir, 'index.json')
    const tmp = `${target}.tmp`
    await writeFile(tmp, JSON.stringify(index), 'utf8')
    await rename(tmp, target)
  }

  return { index, issues, stats }
}

export { hashContent }
