/**
 * preload：contextBridge 最小 API 面（F4 §4.2 白名单镜像，禁止运行时动态扩展）。
 * 当前实现子集：project/analyze/config/engine/system(openPath 受限)。
 * 新增通道 = 主进程 ipcMain + 本文件 + renderer env.d.ts 三处同步（F4 §6 元约定）。
 */
import { contextBridge, ipcRenderer } from 'electron'

const bridge = {
  project: {
    selectDirectory: (): Promise<{ opened: boolean; path?: string }> =>
      ipcRenderer.invoke('project:selectDirectory'),
  },
  analyze: {
    start: (options: {
      projectRoot: string
      respectGitignore?: boolean
      customExclude?: string[]
      customInclude?: string[]
      entries?: string[]
      perfMode?: 'auto' | 0 | 1 | 2
    }): Promise<{ jobId: string }> => ipcRenderer.invoke('analyze:start', options),
    cancel: (): Promise<{ ok: boolean; cancelled: boolean }> => ipcRenderer.invoke('analyze:cancel'),
    onProgress: (jobId: string, handler: (progress: unknown) => void): void => {
      ipcRenderer.on(`analyze:progress:${jobId}`, (_e, progress) => handler(progress))
    },
    onFinish: (jobId: string, handler: (payload: unknown) => void): void => {
      ipcRenderer.on(`analyze:finished:${jobId}`, (_e, payload) => handler(payload))
    },
  },
  config: {
    get: (req: unknown): Promise<{ values: Record<string, unknown> }> => ipcRenderer.invoke('config:get', req),
    set: (req: unknown): Promise<{ ok: boolean; reason?: string; values?: Record<string, unknown> }> =>
      ipcRenderer.invoke('config:set', req),
  },
  engine: {
    onHealth: (handler: (payload: unknown) => void): void => {
      ipcRenderer.on('engine:health', (_e, payload) => handler(payload))
    },
  },
  issues: {
    summary: (): Promise<unknown> => ipcRenderer.invoke('issues:summary'),
    query: (req: unknown): Promise<unknown> => ipcRenderer.invoke('issues:query', req),
  },
  cycles: {
    query: (): Promise<unknown> => ipcRenderer.invoke('cycles:query'),
  },
  clones: {
    query: (req: unknown): Promise<unknown> => ipcRenderer.invoke('clones:query', req),
  },
  deps: {
    query: (): Promise<unknown> => ipcRenderer.invoke('deps:query'),
  },
  governance: {
    query: (): Promise<unknown> => ipcRenderer.invoke('governance:query'),
    set: (req: unknown): Promise<unknown> => ipcRenderer.invoke('governance:set', req),
    clear: (): Promise<unknown> => ipcRenderer.invoke('governance:clear'),
  },
  graph: {
    query: (): Promise<unknown> => ipcRenderer.invoke('graph:query'),
    symbols: (filePath: string): Promise<unknown> => ipcRenderer.invoke('graph:symbols', { filePath }),
    neighborhood: (req: { symbolId: string; direction: 'refs' | 'refBy'; depth: 1 | 2 }): Promise<unknown> =>
      ipcRenderer.invoke('graph:neighborhood', req),
  },
  file: {
    read: (req: { projectRoot: string; filePath: string }): Promise<{ content: string; lines: number }> =>
      ipcRenderer.invoke('file:read', req),
  },
  refs: {
    query: (targetId: string): Promise<unknown> => ipcRenderer.invoke('refs:query', { targetId }),
  },
  exportReport: {
    run: (req: unknown): Promise<unknown> => ipcRenderer.invoke('export:run', req),
  },
  index: {
    info: (projectPath?: string): Promise<unknown> => ipcRenderer.invoke('index:info', { projectPath }),
    clear: (): Promise<unknown> => ipcRenderer.invoke('index:clear'),
  },
  system: {
    openPath: (p: string): Promise<{ opened: boolean }> => ipcRenderer.invoke('system:openPath', { path: p }),
    openExternal: (url: string): Promise<{ opened: boolean }> => ipcRenderer.invoke('system:openExternal', { url }),
  },
  projects: {
    list: (): Promise<unknown> => ipcRenderer.invoke('projects:list'),
    touch: (req: unknown): Promise<unknown> => ipcRenderer.invoke('projects:touch', req),
    update: (req: unknown): Promise<unknown> => ipcRenderer.invoke('projects:update', req),
    clear: (): Promise<unknown> => ipcRenderer.invoke('projects:clear'),
  },
  sample: {
    prepare: (): Promise<unknown> => ipcRenderer.invoke('sample:prepare'),
    reset: (): Promise<unknown> => ipcRenderer.invoke('sample:reset'),
  },
  guide: {
    state: (): Promise<unknown> => ipcRenderer.invoke('guide:state'),
    set: (req: unknown): Promise<unknown> => ipcRenderer.invoke('guide:set', req),
  },
  diag: {
    export: (): Promise<unknown> => ipcRenderer.invoke('diag:export'),
    queryLogs: (): Promise<unknown> => ipcRenderer.invoke('diag:queryLogs'),
  },
  log: {
    fromRenderer: (req: unknown): Promise<unknown> => ipcRenderer.invoke('log:fromRenderer', req),
    setLevel: (req: unknown): Promise<unknown> => ipcRenderer.invoke('log:setLevel', req),
  },
  update: {
    check: (): Promise<unknown> => ipcRenderer.invoke('update:check'),
    config: (req: unknown): Promise<unknown> => ipcRenderer.invoke('update:config', req),
    /** F1 启动静默检查发现有新版时推送（主进程 → 渲染层单向事件） */
    onAvailable: (handler: (version: string) => void): void => {
      ipcRenderer.on('update:available', (_e, version: string) => handler(version))
    },
  },
  privacy: {
    info: (): Promise<unknown> => ipcRenderer.invoke('privacy:info'),
    netCheck: (): Promise<unknown> => ipcRenderer.invoke('privacy:netCheck'),
    wipe: (req: unknown): Promise<unknown> => ipcRenderer.invoke('privacy:wipe', req),
  },
  perf: {
    get: (): Promise<unknown> => ipcRenderer.invoke('perf:mode:get'),
    set: (req: unknown): Promise<unknown> => ipcRenderer.invoke('perf:mode:set', req),
  },
}

contextBridge.exposeInMainWorld('codeScope', bridge)

export type CodeScopeBridgeApi = typeof bridge
