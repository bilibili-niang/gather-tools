/**
 * D4 治理通道 + E3 项目管理通道（挂 registerGovernanceIpc）。
 * 治理按项目维度持久化于 project-state（与索引解耦，重扫/重启/删索引均保留）；
 * E3 最近项目走 projects scope（ConfigStore.readProjects）。
 */
import { existsSync } from 'node:fs'
import { ipcMain } from 'electron'
import { z } from 'zod'
import type { ConfigStore } from './config'
import { projectHasIndex } from './indexStore'

const GovernanceSetSchema = z.object({
  projectPath: z.string().min(1),
  records: z.record(z.string(), z.object({
    status: z.enum(['unprocessed', 'whitelisted', 'false-positive', 'confirmed-issue']),
    note: z.string().optional(),
    updatedAt: z.number(),
  })),
})

const GovernanceQuerySchema = z.object({ projectPath: z.string().min(1) })

const ProjectsTouchSchema = z.object({ path: z.string().min(1), name: z.string().optional() })
const ProjectsUpdateSchema = z.object({
  action: z.enum(['pin', 'unpin', 'remove']),
  path: z.string().min(1),
})
/** 最近项目保留上限（E3 §6：5/10/20） */
const MAX_KEEP_ALLOWED = [5, 10, 20] as const

export function registerGovernanceIpc(deps: { configStore: ConfigStore }): void {
  const { configStore } = deps

  // ---------- governance（D4：三态标记 + 备注，按项目持久化） ----------
  ipcMain.handle('governance:query', (_e, raw: unknown) => {
    // E2E/无项目场景容错：空参返回空记录（渲染层启动即查）
    const req = raw == null || typeof raw !== 'object' ? { projectPath: '' } : GovernanceQuerySchema.parse(raw)
    if (!req.projectPath) return { records: {} }
    const state = configStore.readProjectState(req.projectPath).values
    return { records: state.issueMarks }
  })

  ipcMain.handle('governance:set', (_e, raw: unknown) => {
    const req = GovernanceSetSchema.parse(raw)
    const current = configStore.readProjectState(req.projectPath).values
    const merged: Record<string, { status: string; note?: string; updatedAt: number }> = {}
    // 旧格式（裸字符串）读入即升级为完整记录（F5 issueMarks 升级）
    for (const [id, mark] of Object.entries(current.issueMarks)) {
      if (typeof mark === 'string') merged[id] = { status: mark, updatedAt: Date.now() }
      else merged[id] = mark
    }
    for (const [id, record] of Object.entries(req.records)) {
      merged[id] = record
    }
    // 30 天过期静默清理（D4 §4）
    const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000
    const marks: typeof current.issueMarks = {}
    for (const [id, record] of Object.entries(merged)) {
      if (record.updatedAt < cutoff) continue
      marks[id] = {
        status: z.enum(['unprocessed', 'whitelisted', 'false-positive', 'confirmed-issue']).parse(record.status),
        note: record.note,
        updatedAt: record.updatedAt,
      }
    }
    configStore.writeProjectState(req.projectPath, { ...current, issueMarks: marks })
    return { ok: true, records: marks }
  })

  ipcMain.handle('governance:clear', (_e, raw: unknown) => {
    const req = GovernanceQuerySchema.parse(raw)
    const current = configStore.readProjectState(req.projectPath).values
    configStore.writeProjectState(req.projectPath, { ...current, issueMarks: {} })
    return { ok: true }
  })

  // ---------- projects（E3：最近项目列表 + pin/移除/清空） ----------
  ipcMain.handle('projects:list', () => {
    const projects = configStore.readProjects().values
    const records = [...projects.recent]
      .sort((a, b) => {
        const pa = 'pinned' in a && a.pinned ? 1 : 0
        const pb = 'pinned' in b && b.pinned ? 1 : 0
        if (pa !== pb) return pb - pa
        return b.lastOpenedAt - a.lastOpenedAt
      })
      .map((record) => ({
        ...record,
        // E3 三分支判定依据：项目内 .codescope/index.json 存在（非目录存在）
        hasIndex: projectHasIndex(record.path),
        invalid: !existsSync(record.path),
      }))
    return { records, maxKeep: projects.maxKeep }
  })

  ipcMain.handle('projects:touch', (_e, raw: unknown) => {
    const req = ProjectsTouchSchema.parse(raw)
    const projects = configStore.readProjects().values
    const name = req.name ?? req.path.split(/[\\/]/).filter(Boolean).pop() ?? req.path
    const rest = projects.recent.filter((r) => r.path !== req.path)
    const existing = projects.recent.find((r) => r.path === req.path)
    const record = {
      path: req.path,
      name,
      lastOpenedAt: Date.now(),
      pinned: existing ? ('pinned' in existing ? Boolean(existing.pinned) : false) : false,
    }
    let recent = [record, ...rest]
    // 上限淘汰：先淘汰非固定最旧
    while (recent.length > projects.maxKeep) {
      const victim = recent
        .map((r, i) => ({ r, i }))
        .filter(({ r }) => !('pinned' in r && r.pinned))
        .sort((a, b) => a.r.lastOpenedAt - b.r.lastOpenedAt)[0]
      if (!victim) break
      recent = recent.filter((_, i) => i !== victim.i)
    }
    configStore.writeProjects({ ...projects, recent })
    return { ok: true }
  })

  ipcMain.handle('projects:update', (_e, raw: unknown) => {
    const req = ProjectsUpdateSchema.parse(raw)
    const projects = configStore.readProjects().values
    let recent = [...projects.recent]
    if (req.action === 'pin' || req.action === 'unpin') {
      recent = recent.map((r) => (r.path === req.path ? { ...r, pinned: req.action === 'pin', pinnedAt: req.action === 'pin' ? Date.now() : undefined } : r))
    } else {
      recent = recent.filter((r) => r.path !== req.path)
    }
    configStore.writeProjects({ ...projects, recent })
    return { ok: true }
  })

  ipcMain.handle('projects:clear', () => {
    const projects = configStore.readProjects().values
    // 清空保留固定项（E3 §4）
    const recent = projects.recent.filter((r) => 'pinned' in r && r.pinned)
    configStore.writeProjects({ ...projects, recent })
    return { ok: true }
  })

  void MAX_KEEP_ALLOWED
}
