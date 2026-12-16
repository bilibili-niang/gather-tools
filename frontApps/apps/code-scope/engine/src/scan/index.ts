/**
 * A2 扫描范围展开：默认排除 + .gitignore（可关）+ 自定义 glob（先包含后排除）。
 * 清单仅收引擎可分析扩展名（B1 §5）。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import * as path from 'node:path'
import Ignore from 'ignore'
import picomatch from 'picomatch'
import type { ScanOptions, ScanResult, SourceFile } from '../types'

/** A2 §7 默认排除：目录名（整枝剪除） */
const DEFAULT_EXCLUDE_DIRS = new Set([
  'node_modules',
  'dist',
  'build',
  'out',
  'coverage',
  '.git',
  '.cache',
  '.idea',
  '.vscode',
])

/** A2 §7 默认排除：文件 glob */
const DEFAULT_EXCLUDE_FILES = [
  '*.log',
  '*.min.js',
  'pnpm-lock.yaml',
  'package-lock.json',
  'yarn.lock',
  'bun.lockb',
]

const matchFile = picomatch(DEFAULT_EXCLUDE_FILES, { dot: true })

/** 引擎可分析扩展名（B1 §5：.ts/.tsx/.js/.jsx/.vue/.d.ts + mjs/cjs） */
const ANALYZABLE = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.vue'])

/** 子目录 .gitignore 规则以项目根为基准改写（负模式与根锚定同步处理） */
function scopeGitignoreRules(rules: string[], dirPrefix: string): string[] {
  if (!dirPrefix) return rules
  return rules
    .filter((r) => r && !r.startsWith('#'))
    .map((r) => {
      const negated = r.startsWith('!')
      const body = negated ? r.slice(1) : r
      const anchored = body.startsWith('/')
      const rel = anchored ? body.slice(1) : body
      const scoped = `${dirPrefix}/${rel}`
      return negated ? `!${scoped}` : scoped
    })
}

function readGitignoreRules(dirAbs: string, dirRel: string, ignore: ReturnType<typeof Ignore>): void {
  try {
    const raw = readFileSync(path.join(dirAbs, '.gitignore'), 'utf8')
    const rules = raw.split(/\r?\n/).map((l) => l.trim())
    for (const rule of scopeGitignoreRules(rules, dirRel)) ignore.add(rule)
  } catch {
    // .gitignore 不存在 → 静默跳过（A2 §8）
  }
}

export async function expandScope(projectRoot: string, options: ScanOptions): Promise<ScanResult> {
  const excludeDirs = options.customExclude.filter((g) => g.endsWith('/**') || g.endsWith('/'))
  const excludeFiles = options.customExclude.filter((g) => !excludeDirs.includes(g))
  const matchCustomFile = excludeFiles.length ? picomatch(excludeFiles, { dot: true }) : null
  const matchCustomDir = excludeDirs.length
    ? picomatch(excludeDirs, { dot: true })
    : null
  const matchInclude = options.customInclude.length
    ? picomatch(options.customInclude, { dot: true })
    : null

  const ignore = Ignore()
  if (options.respectGitignore) readGitignoreRules(projectRoot, '', ignore)

  const files: SourceFile[] = []
  let skipped = 0

  const walk = (dirAbs: string, dirRel: string): void => {
    let entries: Array<import('node:fs').Dirent>
    try {
      entries = readdirSync(dirAbs, { withFileTypes: true })
    } catch {
      skipped += 1
      return
    }
    for (const entry of entries) {
      const name = String(entry.name)
      const abs = path.join(dirAbs, name)
      const rel = dirRel ? `${dirRel}/${name}` : name
      if (entry.isDirectory()) {
        // 默认排除目录名 → 整枝剪除
        if (DEFAULT_EXCLUDE_DIRS.has(name)) continue
        // 自定义目录 glob（`dir/**` 形式同时剪除目录前缀）
        if (matchCustomDir?.(rel) || matchCustomDir?.(`${rel}/`)) continue
        if (options.respectGitignore && ignore.ignores(`${rel}/`)) continue
        // 子目录 .gitignore 规则并入（以根为基准改写）
        if (options.respectGitignore) readGitignoreRules(abs, rel, ignore)
        walk(abs, rel)
        continue
      }
      if (!ANALYZABLE.has(path.extname(name).toLowerCase())) continue
      if (matchFile(name) || matchCustomFile?.(rel)) continue
      if (options.respectGitignore && ignore.ignores(rel)) continue
      // 先包含后排除：include 配置非空时不匹配者丢弃（A2 §8 语义）
      if (matchInclude && !matchInclude(rel)) continue
      try {
        files.push({ path: rel, sizeBytes: statSync(abs).size })
      } catch {
        skipped += 1
      }
    }
  }

  walk(projectRoot, '')
  files.sort((a, b) => (a.path < b.path ? -1 : 1))
  return { files, skipped }
}
