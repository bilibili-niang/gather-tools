/// <reference types="vite/client" />

/** preload contextBridge 暴露面（与 electron/preload/index.ts 镜像维护；F4 §4.2） */
interface AnalyzeProgressPayload {
  stage: 'parse' | 'symbols' | 'references' | 'analysis' | 'persist'
  current: number
  total: number
  file?: string
}

interface AnalyzeFinishedPayload {
  jobId: string
  result: {
    stats: {
      files: number
      symbols: number
      edges: number
      skippedParse: number
      issues: {
        unreferencedFile: number
        unreferencedExport: number
        cycle: number
        clonePair: number
        unusedDep: number
        missingDep: number
      }
      mode?: 0 | 1 | 2
      skippedByMode?: string[]
      indexVersion?: string
      rebuildReason?: string
    }
  }
}

interface EngineHealthPayload {
  state: 'normal' | 'recovering' | 'breaker-open' | 'oom-abort'
  crashCount?: number
  lastError?: string
}

interface IssuesSummaryPayload {
  indexVersion: string
  stale: boolean
  categories: { type: string; total: number; confirmed: number; suspect: number; enabled: boolean }[]
}

interface IssueItemPayload {
  id: string
  kind: string
  level: 'confirmed' | 'suspect'
  reason: string
  name: string
  filePath: string
  position?: { line: number; character: number }
  refCount: number
  dynamicRefCount: number
  dynamicRefs: { filePath: string; position: { line: number; character: number }; snippet: string }[]
}

interface IssuesQueryPayload {
  records: IssueItemPayload[]
  total: number
  page: number
  size: number
  dirOptions: string[]
}

interface GraphQueryPayload {
  nodes: { id: string; label: string; dir: string; reachability: string }[]
  edges: { source: string; target: string; weight: number }[]
  cycleEdges?: string[]
}

interface CycleItemPayload {
  id: string
  path: string[]
  suggestedBreakAt: string
  length: number
}

interface ClonePairPayload {
  id: string
  a: { filePath: string; startLine: number; endLine: number }
  b: { filePath: string; startLine: number; endLine: number }
  lines: number
  similarity: number
  tokens: number
}

interface DependencyIssuePayload {
  id: string
  name: string
  version?: string
  section: 'dependencies' | 'devDependencies'
  refs: { filePath: string; position: { line: number; character: number }; via: string }[]
}

interface GovernanceRecordPayload {
  status: 'unprocessed' | 'whitelisted' | 'false-positive' | 'confirmed-issue' | string
  note?: string
  updatedAt: number
}

interface ProjectRecordPayload {
  path: string
  name: string
  lastOpenedAt: number
  pinned?: boolean
  pinnedAt?: number
  hasIndex: boolean
  invalid: boolean
}

interface UpdateCheckPayload {
  status: 'latest' | 'available' | 'failed' | 'dev' | 'throttled'
  currentVersion: string
  latestVersion: string | null
  notes: string | null
  releaseUrl: string | null
}

interface PrivacyInfoPayload {
  dataDir: string
  indexDir: string
  sections: { stored: string[]; notSent: string; verify: string }
}

interface SymbolRefPayload {
  id: string
  name: string
  kind: string
  isExported: boolean
  filePath: string
  line: number
  level: 0 | 1 | 2
  reachability: string
}

interface SymbolsQueryPayload {
  symbols: {
    id: string
    name: string
    kind: string
    isExported: boolean
    refCount: number
    dynamicRefCount: number
    inDegree: number
    outDegree: number
    line: number
    reachability: string
  }[]
}

interface NeighborhoodPayload {
  center: SymbolRefPayload | null
  nodes: SymbolRefPayload[]
  edges: { source: string; target: string; kind: string }[]
  truncated: boolean
}

interface CodeScopeBridge {
  project: {
    selectDirectory(): Promise<{ opened: boolean; path?: string }>
  }
  analyze: {
    start(options: {
      projectRoot: string
      respectGitignore?: boolean
      customExclude?: string[]
      customInclude?: string[]
      entries?: string[]
      perfMode?: 'auto' | 0 | 1 | 2
    }): Promise<{ jobId: string }>
    cancel(): Promise<{ ok: boolean; cancelled: boolean }>
    onProgress(jobId: string, handler: (progress: AnalyzeProgressPayload) => void): void
    onFinish(jobId: string, handler: (payload: AnalyzeFinishedPayload) => void): void
  }
  issues: {
    summary(): Promise<IssuesSummaryPayload>
    query(req: {
      type: string
      level?: string
      keyword?: string
      page: number
      size: number
      includeGoverned?: boolean
    }): Promise<IssuesQueryPayload>
  }
  graph: {
    query(): Promise<GraphQueryPayload>
    symbols(filePath: string): Promise<SymbolsQueryPayload>
    neighborhood(req: { symbolId: string; direction: 'refs' | 'refBy'; depth: 1 | 2 }): Promise<NeighborhoodPayload>
  }
  cycles: {
    query(): Promise<{ cycles: CycleItemPayload[]; cycleEdges: string[] }>
  }
  clones: {
    query(req: { keyword?: string; page: number; size: number }): Promise<{ records: ClonePairPayload[]; total: number; page: number; size: number }>
  }
  deps: {
    query(): Promise<{ unused: DependencyIssuePayload[]; missing: DependencyIssuePayload[]; appliedRules: string[] }>
  }
  governance: {
    query(req: { projectPath: string }): Promise<{ records: Record<string, GovernanceRecordPayload> }>
    set(req: { projectPath: string; records: Record<string, { status: string; note?: string; updatedAt: number }> }): Promise<{ ok: boolean }>
    clear(req: { projectPath: string }): Promise<{ ok: boolean }>
  }
  projects: {
    list(): Promise<{ records: ProjectRecordPayload[]; maxKeep: number }>
    touch(req: { path: string; name?: string }): Promise<{ ok: boolean }>
    update(req: { action: 'pin' | 'unpin' | 'remove'; path: string }): Promise<{ ok: boolean }>
    clear(): Promise<{ ok: boolean }>
  }
  sample: {
    prepare(): Promise<{ path: string }>
    reset(): Promise<{ path: string }>
  }
  guide: {
    state(): Promise<{ guided: boolean }>
    set(req: { guided: boolean }): Promise<{ ok: boolean }>
  }
  diag: {
    export(): Promise<{ path: string }>
    queryLogs(): Promise<{ logDir: string; files: string[]; lines: unknown[] }>
  }
  log: {
    fromRenderer(req: unknown): Promise<{ ok: boolean }>
    setLevel(req: { level: string }): Promise<{ ok: boolean }>
  }
  update: {
    check(): Promise<UpdateCheckPayload>
    config(req: { skipVersion?: string }): Promise<{ ok: boolean }>
    /** F1 启动静默检查发现有新版时推送 */
    onAvailable(handler: (version: string) => void): void
  }
  privacy: {
    info(): Promise<PrivacyInfoPayload>
    netCheck(): Promise<{ outbound: string; note: string }>
    wipe(req: { confirm: 'DELETE' }): Promise<{ ok: boolean }>
  }
  perf: {
    get(): Promise<{ mode: 'auto' | 0 | 1 | 2; locked: boolean; l1Dirs: string[] }>
    set(req: { locked?: boolean; l1Dirs?: string[]; override?: 'auto' | 0 | 1 | 2 }): Promise<{ ok: boolean }>
  }
  file: {
    read(req: { projectRoot: string; filePath: string }): Promise<{ content: string; lines: number }>
  }
  refs: {
    query(targetId: string): Promise<{ records: { from: string; to: string; kind: string; fromFile: string }[] }>
  }
  exportReport: {
    run(req: {
      format: 'markdown' | 'json' | 'csv'
      scope: 'current' | 'all'
      type: 'unreferenced-file' | 'unreferenced-export' | 'cycle' | 'clone-pair' | 'unused-dep' | 'missing-dep'
      level?: 'confirmed' | 'suspect'
      keyword?: string
      dirPath?: string
    }): Promise<{ saved: boolean; filePath?: string; count?: number }>
  }
  index: {
    info(projectPath?: string): Promise<unknown>
    clear(): Promise<unknown>
  }
  config: {
    get(req: {
      scope: 'settings' | 'projects' | 'project-state'
      projectPath?: string
      keys?: string[]
    }): Promise<{ values: Record<string, unknown> }>
    set(req: {
      scope: 'settings' | 'projects' | 'project-state'
      projectPath?: string
      patch: Record<string, unknown>
    }): Promise<{ ok: boolean; reason?: string }>
  }
  engine: {
    onHealth(handler: (payload: EngineHealthPayload) => void): void
  }
  system: {
    openPath(p: string): Promise<{ opened: boolean }>
    openExternal(url: string): Promise<{ opened: boolean }>
  }
}

interface Window {
  codeScope?: CodeScopeBridge
}
