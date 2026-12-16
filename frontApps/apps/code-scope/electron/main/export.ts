/**
 * D5 报告导出通道：export:run（主进程写盘，MD/JSON/CSV 三格式）。
 * 数据源 = AnalyzeManager 内存态；路径默认系统下载目录；入参 zod 校验（F4 镜像）。
 */
import { writeFileSync } from 'node:fs'
import * as path from 'node:path'
import { app, dialog, ipcMain } from 'electron'
import { z } from 'zod'
import type { AnalyzeManager } from './analyzer'

const ExportRunSchema = z.object({
  format: z.enum(['markdown', 'json', 'csv']),
  scope: z.enum(['current', 'all']),
  type: z.enum(['unreferenced-file', 'unreferenced-export', 'cycle', 'clone-pair', 'unused-dep', 'missing-dep']),
  level: z.enum(['confirmed', 'suspect']).optional(),
  keyword: z.string().optional(),
  dirPath: z.string().optional(),
})

type ExportReq = z.infer<typeof ExportRunSchema>
type IssueRecord = {
  id: string
  kind: string
  level: string
  reason: string
  name: string
  filePath: string
  position?: { line: number; character: number }
  refCount: number
  dynamicRefCount: number
}

function buildReport(
  req: ExportReq,
  issues: IssueRecord[],
  meta: { projectName: string; indexVersion: string; builtAt: string },
): { ext: string; mime: string; content: string } {
  if (req.format === 'json') {
    return {
      ext: 'json',
      mime: 'application/json',
      content: JSON.stringify({ meta, issues }, null, 2),
    }
  }
  if (req.format === 'csv') {
    const head = 'kind,level,name,filePath,line,reason,refCount,dynamicRefCount'
    const rows = issues.map((i) =>
      [
        i.kind,
        i.level,
        `"${i.name.replace(/"/g, '""')}"`,
        `"${i.filePath.replace(/"/g, '""')}"`,
        i.position?.line ?? '',
        `"${i.reason.replace(/"/g, '""')}"`,
        i.refCount,
        i.dynamicRefCount,
      ].join(','),
    )
    return { ext: 'csv', mime: 'text/csv', content: [head, ...rows].join('\n') }
  }
  // markdown
  const lines = [
    `# CodeScope 审查报告`,
    '',
    `- 项目：${meta.projectName}`,
    `- 索引版本：${meta.indexVersion}（${meta.builtAt}）`,
    `- 范围：${req.scope === 'all' ? '全部问题' : '当前视图'}`,
    `- 条目数：${issues.length}`,
    '',
  ]
  let currentKind = ''
  const KIND_NAMES: Record<string, string> = {
    'unreferenced-file': '未引用文件',
    'unreferenced-export': '未引用导出',
    'cycle': '循环依赖',
    'clone-pair': '重复代码',
    'unused-dep': '未使用依赖',
    'missing-dep': '缺失依赖',
  }
  for (const i of issues) {
    if (i.kind !== currentKind) {
      currentKind = i.kind
      lines.push(`## ${KIND_NAMES[i.kind] ?? i.kind}（${issues.filter((x) => x.kind === i.kind).length}）`, '')
    }
    lines.push(`- \`${i.filePath}\`${i.position ? `:${i.position.line}` : ''} — **${i.name}**（${i.level === 'confirmed' ? '确定' : '疑似'}）：${i.reason}`)
  }
  return { ext: 'md', mime: 'text/markdown', content: lines.join('\n') }
}

export function registerExportIpc(deps: { getAnalyzer: () => AnalyzeManager & { lastResult: unknown } }): void {
  ipcMain.handle('export:run', async (_e, raw: unknown) => {
    const req = ExportRunSchema.parse(raw)
    const result = deps.getAnalyzer().lastResult as {
      index: { version: string; builtAt: string }
      issues: IssueRecord[]
      projectRoot?: string
    } | null
    if (!result) throw new Error('no analysis result')

    let issues = result.issues.filter((i) => i.kind === req.type)
    // cycle/clone-pair/unused-dep/missing-dep 从 index 归一化（与 issues:query 同构）
    const index = result.index as {
      cycles?: { id: string; path: string[]; suggestedBreakAt: string; length: number }[]
      clones?: { id: string; a: { filePath: string; startLine: number; endLine: number }; b: { filePath: string; startLine: number; endLine: number }; lines: number; similarity: number }[]
      deps?: { unused: { id: string; name: string; section: string; refs: { filePath: string }[] }[]; missing: { id: string; name: string; section: string; refs: { filePath: string }[] }[] }
    }
    if (req.type === 'cycle') {
      issues = (index.cycles ?? []).map((c) => ({
        id: c.id, kind: 'cycle', level: 'confirmed', reason: c.path.join(' → '), name: `${c.length} 节点环`,
        filePath: c.suggestedBreakAt, refCount: c.length, dynamicRefCount: 0,
      }))
    } else if (req.type === 'clone-pair') {
      issues = (index.clones ?? []).map((c) => ({
        id: c.id, kind: 'clone-pair', level: 'suspect', name: `${c.a.filePath.split('/').pop()} ↔ ${c.b.filePath.split('/').pop()}`,
        filePath: `${c.a.filePath}:${c.a.startLine}-${c.a.endLine} ↔ ${c.b.filePath}:${c.b.startLine}-${c.b.endLine}`,
        reason: `${c.lines} 行相似度 ${Math.round(c.similarity * 100)}%`, refCount: 0, dynamicRefCount: 0,
      }))
    } else if (req.type === 'unused-dep' || req.type === 'missing-dep') {
      const rows = req.type === 'unused-dep' ? index.deps?.unused ?? [] : index.deps?.missing ?? []
      issues = rows.map((d) => ({
        id: d.id, kind: req.type, level: req.type === 'missing-dep' ? 'suspect' : 'confirmed',
        name: d.name, filePath: 'package.json', reason: `${d.section} 段`, refCount: d.refs.length, dynamicRefCount: 0,
      }))
    }
    if (req.scope === 'current') {
      if (req.level) issues = issues.filter((i) => i.level === req.level)
      if (req.keyword) {
        const kw = req.keyword.toLowerCase()
        issues = issues.filter((i) => i.name.toLowerCase().includes(kw) || i.filePath.toLowerCase().includes(kw))
      }
    }
    if (issues.length === 0) throw new Error('当前视图无数据')

    let dirPath = req.dirPath
    if (!dirPath) {
      const chosen = await dialog.showOpenDialog({
        title: '选择导出目录',
        properties: ['openDirectory'],
      })
      if (chosen.canceled || chosen.filePaths.length === 0) return { saved: false }
      dirPath = chosen.filePaths[0]
    }
    if (!dirPath) return { saved: false }

    const report = buildReport(req, issues, {
      projectName: path.basename(deps.getAnalyzer().lastProjectRoot ?? 'project'),
      indexVersion: result.index.version,
      builtAt: result.index.builtAt,
    })
    const date = new Date().toISOString().slice(0, 10)
    const filterSuffix = req.scope === 'current' ? `-${req.level ?? 'all'}` : ''
    const fileName = `codescope-report-${req.type}${filterSuffix}-${date}.${report.ext}`
    const filePath = path.join(dirPath, fileName)
    writeFileSync(filePath, report.content, 'utf8')
    return { saved: true, filePath, count: issues.length }
  })

  void app
}
