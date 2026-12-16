/**
 * F5 统一本地配置与状态持久化：唯一存储层（三层 schema + zod 校验 + 原子写 + 自愈）。
 * 其余需求只声明存储键，禁止绕过本层直碰文件系统（F4 CI 规则配合）。
 * 索引数据不经此处（A3 自管，职责分离——F5 §2）。
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import * as path from 'node:path'
import { z } from 'zod'

// ---------- schema（F5 §7 权威表） ----------

export const SettingsSchema = z.object({
  theme: z.enum(['light', 'dark', 'system']).default('system'),
  editorFontSize: z.number().min(11).max(16).default(12.5),
  concurrency: z.number().int().min(1).max(16).default(4),
  respectGitignore: z.boolean().default(true),
  customExcludeGlobs: z.array(z.string()).default([]),
  customIncludeGlobs: z.array(z.string()).default([]),
  autoCheckUpdate: z.boolean().default(true),
  firstRunDone: z.boolean().default(false),
  lastOpenDir: z.string().default(''),
  logLevel: z.enum(['error', 'warn', 'info', 'debug']).default('info'),
  update: z
    .object({
      autoCheck: z.boolean().default(true),
      frequency: z.string().default('weekly'),
      skippedVersion: z.string().optional(),
      lastCheckAt: z.number().optional(),
    })
    .default({}),
  schemaVersion: z.number().int().default(1),
})

export const ProjectRecordSchema = z.object({
  path: z.string(),
  name: z.string(),
  lastOpenedAt: z.number(),
})

export const ProjectsSchema = z.object({
  recent: z.array(ProjectRecordSchema).default([]),
  maxKeep: z.number().int().default(20),
})

export const ProjectStateSchema = z.object({
  whitelist: z.array(z.object({ id: z.string(), reason: z.string().optional(), createdAt: z.number() })).default([]),
  issueMarks: z.record(
    z.string(),
    z.union([
      // 旧格式兼容（F5 升级）：裸状态字符串
      z.enum(['confirmed-issue', 'whitelisted']),
      z.object({
        status: z.enum(['unprocessed', 'whitelisted', 'false-positive', 'confirmed-issue']),
        note: z.string().optional(),
        updatedAt: z.number(),
      }),
    ]),
  ).default({}),
  scanConfig: z
    .object({
      respectGitignore: z.boolean().optional(),
      customExclude: z.array(z.string()).optional(),
      customInclude: z.array(z.string()).optional(),
      concurrency: z.number().int().min(1).max(16).optional(),
    })
    .default({}),
  viewState: z.record(z.string(), z.unknown()).default({}),
  windowState: z
    .object({
      x: z.number().optional(),
      y: z.number().optional(),
      width: z.number().optional(),
      height: z.number().optional(),
      maximized: z.boolean().optional(),
    })
    .default({}),
})

export type Settings = z.infer<typeof SettingsSchema>
export type Projects = z.infer<typeof ProjectsSchema>
export type ProjectState = z.infer<typeof ProjectStateSchema>
export type ConfigScope = 'settings' | 'projects' | 'project-state'

// ---------- 存储实现（zod 校验 + 原子写 + 损坏自愈） ----------

export interface ConfigReadResult<T> {
  values: T
  /** 有值时表示该文件整体损坏已改名 .bak 重建（F5 §7.4 自愈），UI 提示用 */
  healedFile?: string
}

export class ConfigStore {
  private readonly configDir: string
  /** 单写队列（F5 §8：并发写同键后写胜出，串行化执行） */
  private writeQueue: Promise<void> = Promise.resolve()

  constructor(userDataDir: string) {
    this.configDir = path.join(userDataDir, 'codeScope', 'config')
    mkdirSync(this.configDir, { recursive: true })
    mkdirSync(path.join(this.configDir, 'project-state'), { recursive: true })
  }

  private fileFor(scope: ConfigScope, projectPath?: string): string {
    if (scope === 'settings') return path.join(this.configDir, 'settings.json')
    if (scope === 'projects') return path.join(this.configDir, 'projects.json')
    return path.join(this.configDir, 'project-state', `${hashPath(projectPath ?? '')}.json`)
  }

  private schemaFor(scope: ConfigScope) {
    return scope === 'settings' ? SettingsSchema : scope === 'projects' ? ProjectsSchema : ProjectStateSchema
  }

  /** 原子写：tmp + rename（F5 §7.4） */
  private atomicWrite(file: string, data: string): void {
    const tmp = `${file}.tmp`
    writeFileSync(tmp, data, 'utf8')
    renameSync(tmp, file)
  }

  /** 读 + 自愈：损坏文件改名 .bak 后按 schema 默认重建 */
  read<T>(scope: ConfigScope, projectPath: string | undefined, schema: { parse: (v: unknown) => T }, defaults: T): ConfigReadResult<T> {
    const file = this.fileFor(scope, projectPath)
    if (!existsSync(file)) return { values: defaults }
    try {
      const raw = JSON.parse(readFileSync(file, 'utf8'))
      const merged = { ...defaults, ...raw }
      return { values: schema.parse(merged) }
    } catch {
      // F5 §7.4：整体 parse/校验失败 → .bak 保留 + 重建
      let healedFile: string | undefined
      try {
        if (existsSync(file)) {
          healedFile = `${file}.bak`
          if (existsSync(healedFile)) { try { renameSync(healedFile, `${healedFile}.${Date.now()}`) } catch { /* 覆盖旧 bak 失败可忽略 */ } }
          renameSync(file, healedFile)
        }
        this.atomicWrite(file, JSON.stringify(schema.parse(defaults), null, 2))
      } catch {
        healedFile = healedFile ?? file
      }
      return { values: defaults, healedFile }
    }
  }

  /** 即时写（串行队列；视图态等高频键由调用方节流） */
  write(scope: ConfigScope, values: unknown, projectPath?: string): { ok: boolean } {
    const file = this.fileFor(scope, projectPath)
    this.writeQueue = this.writeQueue.then(() => {
      try {
        this.atomicWrite(file, JSON.stringify(values, null, 2))
      } catch {
        // F5 §8：磁盘故障 → 会话内存态继续生效（读侧仍有内存态），退出即丢
      }
    })
    return { ok: true }
  }

  // ---------- 便捷方法（config:get/set IPC 的实现基座） ----------

  readSettings(): ConfigReadResult<Settings> {
    return this.read('settings', undefined, SettingsSchema, SettingsSchema.parse({}))
  }

  readProjects(): ConfigReadResult<Projects> {
    return this.read('projects', undefined, ProjectsSchema, ProjectsSchema.parse({}))
  }

  readProjectState(projectPath: string): ConfigReadResult<ProjectState> {
    return this.read('project-state', projectPath, ProjectStateSchema, ProjectStateSchema.parse({}))
  }

  writeSettings(settings: Settings): void {
    this.write('settings', settings)
  }

  writeProjects(projects: Projects): void {
    this.write('projects', projects)
  }

  writeProjectState(projectPath: string, state: ProjectState): void {
    this.write('project-state', state, projectPath)
  }
}

export function hashPath(p: string): string {
  // 轻量 hash（路径 → 稳定文件名）；sha1 足够，无安全诉求
  let h1 = 0x811c9dc5
  for (let i = 0; i < p.length; i++) {
    h1 ^= p.charCodeAt(i)
    h1 = Math.imul(h1, 0x01000193) >>> 0
  }
  return h1.toString(16).padStart(8, '0') + String(p.length)
}

/** 供 IPC config:get/set 的白名单校验（F4 §4.3：入参 zod 校验） */
export const ConfigGetRequestSchema = z.object({
  scope: z.enum(['settings', 'projects', 'project-state']),
  projectPath: z.string().optional(),
  keys: z.array(z.string()).optional(),
})

export const ConfigSetRequestSchema = z.object({
  scope: z.enum(['settings', 'projects', 'project-state']),
  projectPath: z.string().optional(),
  patch: z.record(z.string(), z.unknown()),
})

/** 按 scope 合并 patch 并校验（返回合并后的全量值；非法 patch 抛 zod 错误） */
export function applyPatch(scope: ConfigScope, store: ConfigStore, projectPath: string | undefined, patch: Record<string, unknown>):
  | { ok: true; values: Record<string, unknown> }
  | { ok: false; reason: string } {
  try {
    if (scope === 'settings') {
      const current = store.readSettings().values
      const merged = SettingsSchema.parse({ ...current, ...patch })
      store.writeSettings(merged)
      return { ok: true, values: merged }
    }
    if (scope === 'projects') {
      const current = store.readProjects().values
      const merged = ProjectsSchema.parse({ ...current, ...patch })
      store.writeProjects(merged)
      return { ok: true, values: merged }
    }
    const current = store.readProjectState(projectPath ?? '').values
    const merged = ProjectStateSchema.parse({ ...current, ...patch })
    store.writeProjectState(projectPath ?? '', merged)
    return { ok: true, values: merged }
  } catch (e) {
    return { ok: false, reason: e instanceof z.ZodError ? e.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') : String(e) }
  }
}
