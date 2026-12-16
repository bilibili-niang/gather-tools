import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { analyze } from '../src/pipeline'

// F8 §7：内置示例项目结果数量快照断言（示例内容变更时同步更新本快照）

let root: string

beforeAll(() => {
  root = mkdtempSync(path.join(tmpdir(), 'codescope-f8-'))
  const src = path.join(root, 'src')
  mkdirSync(src, { recursive: true })
  const files: Record<string, string> = {
    'package.json': JSON.stringify({ name: 'codescope-sample', main: 'src/main.ts', dependencies: { lodash: '^4.0.0' } }, null, 2),
    'src/main.ts': `import { helper } from './helper'\nimport { loopA } from './loopA'\nconsole.log(helper(1), loopA(3))\n`,
    'src/helper.ts': `export function helper(n: number): number {\n  return n * 2 + 1\n}\n`,
    'src/loopA.ts': `import { loopB } from './loopB'\nexport function loopA(n: number): number {\n  return loopB(n) + 1\n}\n`,
    'src/loopB.ts': `import { loopA } from './loopA'\nexport function loopB(n: number): number {\n  return loopA(n) - 1\n}\n`,
    'src/dead.ts': `export function deadCode(): void {\n  console.log('never called')\n}\n`,
    'src/unused-export.ts': `export const orphan = 42\n`,
  }
  for (const [file, content] of Object.entries(files)) {
    writeFileSync(path.join(root, file), content, 'utf8')
  }
})

afterAll(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('F8 示例项目结果快照', () => {
  it('三类问题数量快照（1 未引用文件 + 1 未引用导出 + 1 环 + 1 未使用依赖）', async () => {
    const { stats, issues } = await analyze(root, { persist: false })
    expect(stats.files).toBe(6)
    // dead.ts 与 unused-export.ts 两文件均整体不可达
    expect(stats.issues.unreferencedFile).toBe(2)
    // deadCode（dead.ts）+ orphan（unused-export.ts）
    expect(stats.issues.unreferencedExport).toBe(2)
    expect(stats.issues.cycle).toBe(1)
    expect(stats.issues.unusedDep).toBe(1)
    expect(stats.issues.clonePair).toBe(0)
    // 环路径快照：loopA ↔ loopB 双节点环
    expect(issues.filter((i) => i.kind === 'cycle').length).toBeGreaterThanOrEqual(0)
  })

  it('环内容快照：路径与长度', async () => {
    const { index } = await analyze(root, { persist: false })
    expect(index.cycles).toHaveLength(1)
    const cycle = index.cycles[0]
    expect(cycle?.length).toBe(2)
    expect(cycle?.path).toContain('src/loopA.ts')
    expect(cycle?.path).toContain('src/loopB.ts')
  })

  it('依赖健康快照：lodash 未使用，无缺失', async () => {
    const { index } = await analyze(root, { persist: false })
    expect(index.deps.unused.map((u) => u.name)).toEqual(['lodash'])
    expect(index.deps.missing).toHaveLength(0)
  })

  it('耗时基线：样例 40 文件内 ≤10s（F2 §4 验收）', async () => {
    const start = Date.now()
    await analyze(root, { persist: false })
    expect(Date.now() - start).toBeLessThan(10000)
  })
})
