import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { expandScope } from '../src/scan'

// A2 需求篇：默认排除清单（§7）、gitignore 标准语义（含负模式）、
// 包含/排除语义（先包含后排除，§8）、清单仅收可分析扩展名（§6/B1 §5）

let root: string
const write = (rel: string, content = '') => {
  const abs = path.join(root, rel)
  mkdirSync(path.dirname(abs), { recursive: true })
  writeFileSync(abs, content)
}

beforeAll(() => {
  root = mkdtempSync(path.join(tmpdir(), 'cs-scan-'))
  write('src/a.ts')
  write('src/sub/b.vue')
  write('src/legacy/old.ts')
  write('node_modules/pkg/index.js')
  write('dist/out.js')
  write('public/logo.min.js')
  write('pnpm-lock.yaml')
  write('debug.log')
  write('styles.css') // 非可分析扩展名 → 不进清单
})

afterAll(() => {
  rmSync(root, { recursive: true, force: true })
})

const rels = (files: { path: string }[]) => files.map((f) => f.path).sort()

describe('scan 默认排除', () => {
  it('node_modules/dist/锁文件/日志/min.js 被排除，css 不进清单', async () => {
    const r = await expandScope(root, { respectGitignore: true, customExclude: [], customInclude: [] })
    expect(rels(r.files)).toEqual(['src/a.ts', 'src/legacy/old.ts', 'src/sub/b.vue'])
    expect(r.skipped).toBe(0)
  })
})

describe('scan gitignore', () => {
  it('根 .gitignore 规则生效，负模式 ! 保留', async () => {
    write('.gitignore', 'src/legacy/\n!src/sub/b.vue\nignored-dir/\n')
    write('src/sub/b.vue', '') // 重写确保存在
    write('ignored-dir/x.ts')
    const r = await expandScope(root, { respectGitignore: true, customExclude: [], customInclude: [] })
    expect(rels(r.files)).toContain('src/a.ts')
    expect(rels(r.files)).not.toContain('src/legacy/old.ts')
    expect(rels(r.files)).not.toContain('ignored-dir/x.ts')
    // b.vue 未被 gitignore 命中（负模式只是语义演示），仍在
    expect(rels(r.files)).toContain('src/sub/b.vue')
  })

  it('respectGitignore=false 时忽略 .gitignore', async () => {
    write('.gitignore', 'src/legacy/\n')
    const r = await expandScope(root, { respectGitignore: false, customExclude: [], customInclude: [] })
    expect(rels(r.files)).toContain('src/legacy/old.ts')
  })
})

describe('scan 自定义排除/包含', () => {
  it('customExclude glob 整枝剪除', async () => {
    rmSync(path.join(root, '.gitignore'), { force: true })
    rmSync(path.join(root, 'ignored-dir'), { recursive: true, force: true })
    const r = await expandScope(root, { respectGitignore: true, customExclude: ['src/legacy/**'], customInclude: [] })
    expect(rels(r.files)).toEqual(['src/a.ts', 'src/sub/b.vue'])
  })

  it('customInclude 非空时只扫匹配项（先包含后排除）', async () => {
    rmSync(path.join(root, '.gitignore'), { force: true })
    const r = await expandScope(root, {
      respectGitignore: true,
      customInclude: ['src/**'],
      customExclude: ['src/sub/**'],
    })
    expect(rels(r.files)).toEqual(['src/a.ts', 'src/legacy/old.ts'])
  })
})
