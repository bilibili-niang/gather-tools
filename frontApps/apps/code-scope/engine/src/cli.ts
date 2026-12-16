/**
 * CodeScope CLI（阶段 1 引擎验证形态；F8 基准回归与 dogfood 用）。
 * 用法：pnpm codeScope:cli -- <projectRoot> [--json] [--no-persist]
 */
import process from 'node:process'
import * as path from 'node:path'
import { analyze } from './pipeline'
import { ANALYZER_VERSION } from './types'

async function main(): Promise<void> {
  const args = process.argv.slice(2)
  const projectRoot = args.find((a) => !a.startsWith('--'))
  const asJson = args.includes('--json')
  const persist = !args.includes('--no-persist')

  if (!projectRoot) {
    console.error('用法: codeScope-cli <projectRoot> [--json] [--no-persist]')
    process.exit(1)
  }
  const root = path.resolve(projectRoot)

  const started = Date.now()
  const result = await analyze(root, {
    respectGitignore: true,
    persist,
    onProgress: (p) => {
      if (!asJson && p.current % 200 === 0) {
        console.log(`[${p.stage}] ${p.current}/${p.total}`)
      }
    },
  })
  const elapsed = ((Date.now() - started) / 1000).toFixed(1)

  if (asJson) {
    console.log(JSON.stringify({
      engineVersion: ANALYZER_VERSION,
      indexVersion: result.index.version,
      elapsedSec: Number(elapsed),
      stats: result.stats,
      issues: result.issues.slice(0, 50),
    }, null, 2))
    return
  }

  console.log(`CodeScope 引擎 v${ANALYZER_VERSION} · ${root}`)
  console.log(`文件 ${result.stats.files} · 符号 ${result.stats.symbols} · 边 ${result.stats.edges} · 解析失败 ${result.stats.skippedParse}`)
  console.log(`未引用文件 ${result.stats.issues.unreferencedFile} · 未引用导出 ${result.stats.issues.unreferencedExport}`)
  console.log(`耗时 ${elapsed}s${persist ? ' · 索引已写入 .codescope/index.json' : ''}`)
  for (const issue of result.issues.slice(0, 10)) {
    console.log(`  [${issue.level === 'confirmed' ? '确定' : '疑似'}] ${issue.filePath}${issue.position ? `:${issue.position.line}` : ''} ${issue.name}`)
  }
  if (result.issues.length > 10) console.log(`  … 共 ${result.issues.length} 条`)
}

void main()
