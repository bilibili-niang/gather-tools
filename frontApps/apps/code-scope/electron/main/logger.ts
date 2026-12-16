/**
 * F3 本地日志系统：分级结构化日志（JSON Lines 按日一文件，7 天/20MB 滚动）。
 * 写入即脱敏：用户目录→<USER>、项目根→<PROJECT>。三源（main/renderer/worker）统一经此落盘。
 */
import { appendFileSync, existsSync, readdirSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import * as path from 'node:path'

export type LogLevel = 'error' | 'warn' | 'info' | 'debug'

const LEVEL_WEIGHT: Record<LogLevel, number> = { error: 0, warn: 1, info: 2, debug: 3 }

/** 滚动阈值（F3 §4：7 天 + 单文件 20MB） */
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000
const MAX_FILE_BYTES = 20 * 1024 * 1024

export class Logger {
  private readonly logDir: string
  private level: LogLevel = 'info'
  private currentDate = ''
  /** 脱敏用：启动时固化的敏感前缀集 */
  private redactions: { pattern: RegExp; replacement: string }[] = []

  constructor(
    userDataDir: string,
    context: { homeDir?: string; projectRoot?: string } = {},
  ) {
    this.logDir = path.join(userDataDir, 'codeScope', 'logs')
    if (!existsSync(this.logDir)) {
      try { writeFileSync(this.logDir, '', { flag: 'ignore' }) } catch { /* ignore */ }
    }
    this.buildRedactions(context)
    this.rotateByAge()
  }

  private buildRedactions(context: { homeDir?: string; projectRoot?: string }): void {
    const home = context.homeDir
    const project = context.projectRoot
    if (home) {
      this.redactions.push({ pattern: new RegExp(home.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), replacement: '<USER>' })
      // AppData 路径里的用户名段已随 home 前缀整体替换
    }
    if (project) {
      this.redactions.push({ pattern: new RegExp(project.replace(/[.*^${}()|[\]\\]/g, '\\$&'), 'g'), replacement: '<PROJECT>' })
    }
  }

  setProjectRoot(projectRoot: string): void {
    this.redactions = this.redactions.filter((r) => r.replacement !== '<PROJECT>')
    if (projectRoot) {
      this.redactions.push({ pattern: new RegExp(projectRoot.replace(/[.*^${}()|[\]\\]/g, '\\$&'), 'g'), replacement: '<PROJECT>' })
    }
  }

  setLevel(level: LogLevel): void {
    this.level = level
  }

  /** 脱敏：长路径与用户名占位替换（F3 §4） */
  sanitize(text: string): string {
    let out = text
    for (const r of this.redactions) out = out.replace(r.pattern, r.replacement)
    return out
  }

  private fileFor(date: string): string {
    return path.join(this.logDir, `codescope-${date}.jsonl`)
  }

  /** 按天切文件 + 启动清理过期（7 天） */
  private rotateByAge(): void {
    try {
      if (!existsSync(this.logDir)) return
      const cutoff = Date.now() - MAX_AGE_MS
      for (const file of readdirSync(this.logDir)) {
        if (!file.endsWith('.jsonl')) continue
        const full = path.join(this.logDir, file)
        if (statSync(full).mtimeMs < cutoff) {
          try { unlinkSync(full) } catch { /* 独占占用跳过 */ }
        }
      }
    } catch { /* 清理失败不影响主流程 */ }
  }

  log(level: LogLevel, source: string, msg: string, extra?: unknown): void {
    if (LEVEL_WEIGHT[level] > LEVEL_WEIGHT[this.level]) return
    const today = new Date().toISOString().slice(0, 10)
    if (today !== this.currentDate) {
      this.currentDate = today
      this.rotateByAge()
    }
    const line = {
      ts: new Date().toISOString(),
      level,
      source,
      msg: this.sanitize(String(msg)).slice(0, 2000),
      ...(extra !== undefined ? { extra: this.sanitize(JSON.stringify(extra) ?? '').slice(0, 2048) } : {}),
    }
    try {
      const file = this.fileFor(today)
      if (existsSync(file) && statSync(file).size > MAX_FILE_BYTES) {
        renameSync(file, `${file}.${Date.now()}.bak`)
      }
      appendFileSync(file, `${JSON.stringify(line)}\n`, 'utf8')
    } catch { /* 磁盘故障静默（F5 同款策略） */ }
  }

  error(source: string, msg: string, extra?: unknown): void { this.log('error', source, msg, extra) }
  warn(source: string, msg: string, extra?: unknown): void { this.log('warn', source, msg, extra) }
  info(source: string, msg: string, extra?: unknown): void { this.log('info', source, msg, extra) }
  debug(source: string, msg: string, extra?: unknown): void { this.log('debug', source, msg, extra) }

  get directory(): string { return this.logDir }

  /** 读取最近 N 天日志（diag:queryLogs 数据源） */
  readRecent(days = 3): { files: string[]; lines: Record<string, unknown>[] } {
    if (!existsSync(this.logDir)) return { files: [], lines: [] }
    const files = readdirSync(this.logDir)
      .filter((f) => f.endsWith('.jsonl'))
      .sort()
      .reverse()
      .slice(0, days)
    const lines: Record<string, unknown>[] = []
    for (const file of files) {
      try {
        const content = statSync(path.join(this.logDir, file)).size > MAX_FILE_BYTES
          ? ''
          : writeFromTail(path.join(this.logDir, file))
        for (const raw of content.split('\n')) {
          if (!raw.trim()) continue
          try { lines.push(JSON.parse(raw) as Record<string, unknown>) } catch { /* 单行损坏跳过 */ }
        }
      } catch { /* 文件不可读跳过 */ }
    }
    return { files, lines }
  }
}

/** 读文件尾部最多 1000 行（大文件保护） */
function writeFromTail(file: string): string {
  const content = require('node:fs').readFileSync(file, 'utf8') as string
  const lines = content.split('\n')
  return lines.slice(-1000).join('\n')
}
