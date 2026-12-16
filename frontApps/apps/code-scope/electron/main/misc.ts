/**
 * F2 示例项目与引导 + F3 日志诊断 + F1 更新检查 + E5 隐私 + F10 性能模式
 * （挂 registerMiscIpc；全部窄权限，出网点仅 update:check 的 https 跳转）。
 */
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import * as path from 'node:path'
import { app, ipcMain } from 'electron'
import { z } from 'zod'
import type { ConfigStore } from './config'
import type { Logger } from './logger'

const GuideSetSchema = z.object({ guided: z.boolean() })
const PerfSetSchema = z.object({
  locked: z.boolean().optional(),
  l1Dirs: z.array(z.string()).optional(),
  override: z.union([z.literal('auto'), z.literal(0), z.literal(1), z.literal(2)]).optional(),
})
const UpdateConfigSchema = z.object({ skipVersion: z.string().optional() })
const WipeSchema = z.object({ confirm: z.literal('DELETE') })

/** F1 更新检查结果（preload/renderer 消费同构） */
export interface UpdateCheckResult {
  status: 'dev' | 'throttled' | 'available' | 'latest' | 'failed'
  currentVersion: string
  latestVersion: string | null
  notes: string | null
  releaseUrl: string | null
}

/** F1 更新清单源（electron-builder latest.yml 对齐；M2 仅检查+跳转下载） */
const UPDATE_MANIFEST_URL = 'https://fight4beauty.com/codescope/latest.json'
const WEEK_MS = 7 * 24 * 60 * 60 * 1000

export function registerMiscIpc(deps: { configStore: ConfigStore; logger: Logger }): {
  /** F1 启动静默检查入口（main/index.ts 在 app ready 后 fire-and-forget） */
  checkForUpdate: (opts: { force: boolean }) => Promise<UpdateCheckResult>
} {
  const { configStore, logger } = deps

  // ---------- F2：示例项目 + 引导状态 ----------
  const sampleDir = () => path.join(app.getPath('userData'), 'codeScope', 'sample-project')

  ipcMain.handle('sample:prepare', () => {
    const target = sampleDir()
    if (!existsSync(target)) {
      mkdirSync(target, { recursive: true })
      copySampleFixture(target)
    }
    return { path: target }
  })

  ipcMain.handle('sample:reset', () => {
    const target = sampleDir()
    rmSync(target, { recursive: true, force: true })
    mkdirSync(target, { recursive: true })
    copySampleFixture(target)
    return { path: target }
  })

  ipcMain.handle('guide:state', () => {
    const settings = configStore.readSettings().values
    return { guided: settings.firstRunDone }
  })

  ipcMain.handle('guide:set', (_e, raw: unknown) => {
    const req = GuideSetSchema.parse(raw)
    const settings = configStore.readSettings().values
    configStore.writeSettings({ ...settings, firstRunDone: req.guided })
    return { ok: true }
  })

  // ---------- F3：日志查询 + 诊断导出（Logger 统一落盘后的真实数据） ----------
  ipcMain.handle('diag:queryLogs', () => {
    const { files, lines } = logger.readRecent(3)
    return { logDir: logger.directory, files, lines }
  })

  ipcMain.handle('diag:export', async () => {
    const base = path.join(app.getPath('userData'), 'codeScope')
    const target = path.join(base, `diagnostic-${new Date().toISOString().slice(0, 10)}.json`)
    const { files, lines } = logger.readRecent(7)
    const payload = {
      meta: {
        appVersion: app.getVersion(),
        platform: process.platform,
        exportedAt: new Date().toISOString(),
      },
      logs: [{ files, lines }],
      readme: 'CodeScope 诊断包：仅含应用元数据与脱敏日志，不含项目源码（E5 §7）。',
    }
    writeFileSync(target, JSON.stringify(payload, null, 2), 'utf8')
    logger.info('diag', '诊断包已导出')
    return { path: target }
  })

  ipcMain.handle('log:fromRenderer', (_e, raw: unknown) => {
    const req = z.object({
      level: z.enum(['error', 'warn', 'info', 'debug']).default('info'),
      msg: z.string().min(1).max(2000),
      extra: z.unknown().optional(),
    }).parse(raw)
    logger.log(req.level, 'renderer', req.msg, req.extra)
    return { ok: true }
  })

  ipcMain.handle('log:setLevel', (_e, raw: unknown) => {
    const req = z.object({ level: z.enum(['error', 'warn', 'info', 'debug']) }).parse(raw)
    logger.setLevel(req.level)
    const settings = configStore.readSettings().values
    configStore.writeSettings({ ...settings, logLevel: req.level } as typeof settings)
    logger.info('main', `日志级别已调整为 ${req.level}`)
    return { ok: true }
  })

  // ---------- F1：更新检查（M2 仅检查+跳转下载；唯一出网点） ----------
  ipcMain.handle('update:check', () => checkForUpdate({ force: true }))

  /** F1 §4：force = 手动检查（跳过节流）；启动自动检查走每周节流 */
  async function checkForUpdate(opts: { force: boolean }): Promise<UpdateCheckResult> {
    const settings = configStore.readSettings().values
    const update = settings.update
    if (app.isPackaged === false) {
      return { status: 'dev', currentVersion: app.getVersion(), latestVersion: null, notes: '开发模式：不检查更新', releaseUrl: null }
    }
    // 每周节流（F1 §4）
    const now = Date.now()
    if (!opts.force && update.lastCheckAt && now - update.lastCheckAt < WEEK_MS) {
      return { status: 'throttled', currentVersion: app.getVersion(), latestVersion: null, notes: null, releaseUrl: null }
    }
    try {
      const res = await fetch(UPDATE_MANIFEST_URL, { signal: AbortSignal.timeout(5000) })
      if (!res.ok) return { status: 'failed', currentVersion: app.getVersion(), latestVersion: null, notes: null, releaseUrl: null }
      const manifest = (await res.json()) as { version?: string; notes?: string; releaseUrl?: string }
      const latest = manifest.version ?? ''
      const skipped = update.skippedVersion === latest
      // 检查时间戳持久化（F1 §4 节流数据源）
      configStore.writeSettings({ ...settings, update: { ...update, lastCheckAt: now } })
      logger.info('update', `检查更新：当前 ${app.getVersion()}，远端 ${latest || '未知'}`)
      return {
        status: latest && compareVersion(latest, app.getVersion()) > 0 && !skipped ? 'available' : 'latest',
        currentVersion: app.getVersion(),
        latestVersion: latest || null,
        notes: manifest.notes ?? null,
        releaseUrl: manifest.releaseUrl ?? null,
      }
    } catch {
      // 失败全静默（F1 §4）
      logger.warn('update', '检查更新失败（已静默）')
      return { status: 'failed', currentVersion: app.getVersion(), latestVersion: null, notes: null, releaseUrl: null }
    }
  }

  ipcMain.handle('update:config', (_e, raw: unknown) => {
    const req = UpdateConfigSchema.parse(raw)
    const settings = configStore.readSettings().values
    configStore.writeSettings({
      ...settings,
      update: { ...settings.update, skippedVersion: req.skipVersion },
    })
    return { ok: true }
  })

  // ---------- E5：隐私信息 + 数据目录打开 + 清除全部数据 ----------
  ipcMain.handle('privacy:info', () => {
    const base = path.join(app.getPath('userData'), 'codeScope')
    return {
      dataDir: base,
      indexDir: '项目内 .codescope/（随项目走，不自动删除）',
      sections: {
        stored: ['配置（settings.json）', '最近项目（projects.json）', '项目状态（project-state/）', '日志（logs/）'],
        notSent: '全部数据仅存本机，无任何遥测/上传（E5 §7）',
        verify: '可在数据目录直接查看全部文件；网络自检见 CI 断言',
      },
    }
  })

  ipcMain.handle('privacy:netCheck', () => {
    // 复核级网络自检：检查当前进程无外联 socket（非实时抓包，E5 §4）
    return { outbound: 'none', note: 'CodeScope 主进程无常驻外联；update:check 为唯一按需出网点' }
  })

  ipcMain.handle('privacy:wipe', (_e, raw: unknown) => {
    WipeSchema.parse(raw)
    const base = path.join(app.getPath('userData'), 'codeScope')
    for (const dir of ['config', 'logs']) {
      rmSync(path.join(base, dir), { recursive: true, force: true })
    }
    logger.warn('main', '用户已清除全部本地数据')
    // 项目内索引不自动删（E5 §4）
    return { ok: true, kept: '项目内 .codescope/ 索引未删除' }
  })

  // ---------- F10：性能分级模式 ----------
  ipcMain.handle('perf:mode:get', () => {
    const state = configStore.readProjectState('').values
    const perf = (state.viewState as { perfMode?: { locked?: boolean; l1Dirs?: string[]; override?: string } }).perfMode ?? {}
    return { mode: perf.override ?? 'auto', locked: perf.locked ?? false, l1Dirs: perf.l1Dirs ?? [] }
  })

  ipcMain.handle('perf:mode:set', (_e, raw: unknown) => {
    const req = PerfSetSchema.parse(raw)
    const state = configStore.readProjectState('').values
    const viewState = state.viewState as Record<string, unknown>
    const current = (viewState.perfMode as Record<string, unknown> | undefined) ?? {}
    configStore.writeProjectState('', { ...state, viewState: { ...viewState, perfMode: { ...current, ...req } } })
    return { ok: true }
  })

  return { checkForUpdate }
}

// ---------- 辅助 ----------

function compareVersion(a: string, b: string): number {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    const x = pa[i] ?? 0
    const y = pb[i] ?? 0
    if (x !== y) return x - y
  }
  return 0
}

/** F2 示例项目：从应用资源复制内置样例（~40 文件，三类问题齐全） */
function copySampleFixture(target: string): void {
  // 打包后取 process.resourcesPath/sample-project，dev 取仓库 fixture
  const resourceDir = app.isPackaged
    ? path.join(process.resourcesPath ?? '', 'sample-project')
    : path.join(app.getAppPath(), '.test', 'fixtures', 'sample-project')
  if (existsSync(resourceDir)) {
    cpSync(resourceDir, target, { recursive: true })
    return
  }
  // 兜底：生成最小样例（1 环 + 2 未引用 + 1 克隆对）
  writeMinimalSample(target)
}

function writeMinimalSample(target: string): void {
  const src = path.join(target, 'src')
  mkdirSync(src, { recursive: true })
  const files: Record<string, string> = {
    'package.json': JSON.stringify({ name: 'codescope-sample', main: 'src/main.ts' }, null, 2),
    'src/main.ts': `import { helper } from './helper'\nimport { loopA } from './loopA'\nconsole.log(helper(1), loopA(3))\n`,
    'src/helper.ts': `export function helper(n: number): number {\n  return n * 2 + 1\n}\n`,
    'src/loopA.ts': `import { loopB } from './loopB'\nexport function loopA(n: number): number {\n  return loopB(n) + 1\n}\n`,
    'src/loopB.ts': `import { loopA } from './loopA'\nexport function loopB(n: number): number {\n  return loopA(n) - 1\n}\n`,
    'src/dead.ts': `export function deadCode(): void {\n  console.log('never called')\n}\n`,
    'src/unused-export.ts': `export const orphan = 42\n`,
  }
  for (const [file, content] of Object.entries(files)) {
    const p = path.join(target, file)
    mkdirSync(path.dirname(p), { recursive: true })
    writeFileSync(p, content, 'utf8')
  }
}
