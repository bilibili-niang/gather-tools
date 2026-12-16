/**
 * CodeScope 契约类型（工程章程 §3 铁律 3：唯一权威定义处；
 * electron/main 与 src/renderer 一律从此处导入，禁止两处手写）。
 *
 * 字段语义以需求说明书为准：B1 §6/§7（ExtractResult/SymbolNode）、
 * B2 §6（EdgeDetail）、B3 §7（CodeIndex/IssueItem/档位表）、A2 §6（进度事件）。
 */

/** 引擎版本；随应用版本节奏走（阶段 4 封版 v0.1.0） */
export const ANALYZER_VERSION = '0.0.0'

/** 索引结构版本；不兼容变更 +1 minor 触发 F7 迁移/重建 */
export const INDEX_VERSION = '1.1'

// ---------- A2 扫描 ----------

/** 引擎可分析的源文件扩展名（B1 §5 判类型清单） */
export const ANALYZABLE_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.vue'] as const

/** 扫描选项（A2 §7；持久化字段名与 F5 project-state 对齐） */
export interface ScanOptions {
  respectGitignore: boolean
  customExclude: string[]
  customInclude: string[]
}

export interface ScanResult {
  /** 可分析文件（相对项目根的 POSIX 路径，升序） */
  files: SourceFile[]
  /** 扫描中消失/不可读而跳过的数量（A2 §8） */
  skipped: number
}

export interface SourceFile {
  path: string
  sizeBytes: number
}

/** 分析五阶段（A2 §6 进度事件枚举） */
export type AnalyzeStage = 'parse' | 'symbols' | 'references' | 'analysis' | 'persist'

export interface AnalyzeProgress {
  stage: AnalyzeStage
  current: number
  total: number
  file?: string
}

// ---------- B1 符号提取 ----------

/** 符号种类（B1 §6；中文映射：function=函数/class=类/const=常量/type=类型/default=默认导出/namespace=命名空间） */
export type SymbolKind = 'function' | 'class' | 'const' | 'type' | 'default' | 'namespace'

/** 每个可分析文件的提取产物（B1 §6；imports/exportAliases 为 B2 消费的附加产出） */
export interface ExtractResult {
  filePath: string
  hash: string
  symbols: ExtractedSymbol[]
  /** 仅 .vue：模板中出现的标识符（B2 计为文件内引用） */
  templateIdentifiers?: string[]
  /** defineExpose 成员（SFC 导出语义） */
  exposed?: string[]
  /** B1 顺带收集的 import/re-export/require/dynamic 声明（B2 建边输入，避免二次解析） */
  imports?: ImportInfo[]
  /** 导出别名表：对外名 b → 本地名 a（B1 §7 R5） */
  exportAliases?: Record<string, string>
  /** 有值时本文件跳过后续阶段（B1 §8） */
  parseError?: string
  /** .d.ts/ambient 全文件标记：不参与未引用判定（B3 消费时过滤） */
  ambient?: boolean
  /** 纯模板组件标记（B1 §8：无 script 块） */
  sfcTemplateOnly?: boolean
}

/** import/re-export/require/dynamic 声明（B2 §7.1 建边输入） */
export interface ImportInfo {
  kind: 'import' | 'require' | 'dynamic' | 're-export'
  /** 原始模块说明符；变量动态 import → '<dynamic>' */
  specifier: string
  named: { name: string; alias: string }[]
  defaultImport?: string
  namespaceImport?: string
  sideEffect: boolean
  typeOnly: boolean
  position: { line: number; character: number }
  lineText: string
}

export interface ExtractedSymbol {
  /** `${filePath}#${name}`；default 导出 name 固定 'default' */
  id: string
  name: string
  kind: SymbolKind
  line: number
  isExported: boolean
}

// ---------- B2 引用解析 ----------

export type EdgeKind = 'import' | 'dynamic-import' | 're-export' | 'external'

/** 位置级证据（B2 §6；D3 直接渲染） */
export interface EdgeDetail {
  /** 符号 id 或文件路径（文件级 side-effect 边） */
  from: string
  to: string
  kind: EdgeKind
  position: { line: number; character: number }
  /** 该行源码快照（≤200 截断） */
  lineText: string
}

// ---------- B3 索引与判定 ----------

/** 索引图数据（B3 §7；JSON 持久化于项目内索引目录） */
export interface CodeIndex {
  version: string
  /** 引擎版本（诊断用，F7） */
  engineVersion: string
  builtAt: string
  entries: string[]
  files: Record<string, FileNode>
  symbols: Record<string, SymbolNode>
  edges: CodeEdge[]
  /** 循环依赖（B4） */
  cycles: CycleItem[]
  /** 环边集合（from#to），C1 图高亮消费（B4） */
  cycleEdges: string[]
  /** 重复代码对（B5） */
  clones: ClonePairItem[]
  /** 依赖健康（B6） */
  deps: DepHealthResult
  /** A3 增量缓存：每文件提取产物（含 hash），重扫时 hash 一致直接复用 */
  extracts?: Record<string, ExtractResult>
}

export interface FileNode {
  path: string
  /** 内容 hash（A3 缓存复用键） */
  hash: string
  isEntry: boolean
  reachability: 'reachable' | 'unreachable' | 'unreachable-but-dynamic-ref'
  /** ambient 标记（.d.ts 等，B3 判定过滤） */
  ambient?: boolean
}

export interface SymbolNode {
  id: string
  name: string
  kind: SymbolKind
  filePath: string
  line: number
  isExported: boolean
  refCount: number
  dynamicRefCount: number
  ambient?: boolean
}

export interface CodeEdge {
  from: string
  to: string
  kind: Exclude<EdgeKind, 'external'>
}

/** 问题档位（B3 §7：确定零引用 / 疑似未使用） */
export type IssueLevel = 'confirmed' | 'suspect'

/** 治理状态（D4） */
export type GovernanceStatus = 'unprocessed' | 'whitelisted' | 'false-positive' | 'confirmed-issue'

export type IssueKind = 'unreferenced-file' | 'unreferenced-export' | 'cycle' | 'clone-pair' | 'unused-dep' | 'missing-dep'

/** B4 循环依赖条目（B4 §6） */
export interface CycleItem {
  id: string
  /** 完整环路径（文件级，依次引用首尾相接） */
  path: string[]
  /** 建议破环点（环内被引用最多文件） */
  suggestedBreakAt: string
  length: number
}

/** B5 重复代码条目（B5 §6） */
export interface ClonePairItem {
  id: string
  a: CloneSegment
  b: CloneSegment
  lines: number
  similarity: number
  tokens: number
}

export interface CloneSegment {
  filePath: string
  startLine: number
  endLine: number
}

/** B6 依赖健康条目（B6 §6） */
export interface DependencyIssueItem {
  id: string
  name: string
  version?: string
  /** package.json 依赖段 */
  section: 'dependencies' | 'devDependencies'
  refs: { filePath: string; position: { line: number; character: number }; via: string }[]
}

/** B6 依赖健康产物（DepHealthIndex） */
export interface DepHealthResult {
  unused: DependencyIssueItem[]
  missing: DependencyIssueItem[]
  appliedRules: string[]
}

/** 问题条目（B3 §6 IssueItem） */
export interface IssueItem {
  id: string
  kind: IssueKind
  level: IssueLevel
  /** 理由文案由引擎生成，前端不拼逻辑 */
  reason: string
  name: string
  filePath: string
  position?: { line: number; character: number }
  refCount: number
  dynamicRefCount: number
  dynamicRefs: DynamicRef[]
  governance: GovernanceStatus
}

export interface DynamicRef {
  filePath: string
  position: { line: number; character: number }
  snippet: string
}

/** 扫描统计（B3 §6 analyze:finished.stats） */
export interface AnalyzeStats {
  files: number
  symbols: number
  edges: number
  issues: {
    unreferencedFile: number
    unreferencedExport: number
    cycle: number
    clonePair: number
    unusedDep: number
    missingDep: number
  }
  skippedParse: number
}
