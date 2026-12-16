import { describe, expect, it } from 'vitest'
import { extractFromContent } from '../src/extract'
import { buildEdges } from '../src/resolve'
import { detectIssues, type DetectInput } from '../src/detect'
import type { ExtractResult } from '../src/types'

// B3 §7 档位判定规则表 + §8 边界（ambient 过滤/入口空降级）

function makeInput(specs: Record<string, string>, entries: string[]): DetectInput {
  const files = new Map<string, { content: string; extract: ExtractResult }>()
  for (const [p, content] of Object.entries(specs)) {
    files.set(p, { content, extract: extractFromContent(p, content) })
  }
  const resolution = buildEdges({ files, aliases: {} })
  return { files, resolution, entries }
}

const ids = (r: ReturnType<typeof detectIssues>) =>
  r.filter((i) => i.kind !== 'cycle').map((i) => i.id)

describe('B3 档位判定', () => {
  it('文件不可达且无动态引用 → 确定零引用', () => {
    const r = detectIssues(
      makeInput(
        {
          'main.ts': `import { used } from './used'\nused\n`,
          'used.ts': `export const used = 1\n`,
          'dead.ts': `export const gone = 1\n`,
        },
        ['main.ts'],
      ),
    )
    expect(ids(r)).toContain('dead.ts')
    const dead = r.find((i) => i.id === 'dead.ts')
    expect(dead?.level).toBe('confirmed')
  })

  it('导出零引用 → 确定未引用导出；文件可达不产生文件级条目', () => {
    const r = detectIssues(
      makeInput(
        {
          'main.ts': `import { used } from './used'\nused\n`,
          'used.ts': `export const used = 1\nexport const orphan = 2\n`,
        },
        ['main.ts'],
      ),
    )
    expect(ids(r)).toContain('used.ts#orphan')
    expect(ids(r)).not.toContain('used.ts')
    const orphan = r.find((i) => i.id === 'used.ts#orphan')
    expect(orphan?.level).toBe('confirmed')
  })

  it('动态引用命中 → 疑似档（文件不升确定）', () => {
    const r = detectIssues(
      makeInput(
        {
          'main.ts': `const table = { dyn }\ntable['dyn']\n`,
          'dyn.ts': `export const dyn = 1\n`,
        },
        ['main.ts'],
      ),
    )
    const entry = r.find((i) => i.id === 'dyn.ts')
    expect(entry?.level).toBe('suspect')
    expect(entry?.dynamicRefs.length).toBeGreaterThan(0)
  })

  it('入口本身不进未引用清单', () => {
    const r = detectIssues(
      makeInput(
        {
          'main.ts': `export const boot = 1\n`,
        },
        ['main.ts'],
      ),
    )
    expect(ids(r)).not.toContain('main.ts')
  })

  it('ambient（.d.ts）不参与判定', () => {
    const r = detectIssues(
      makeInput(
        {
          'main.ts': `export const boot = 1\n`,
          'types.d.ts': `export declare const whatever: number\n`,
        },
        ['main.ts'],
      ),
    )
    expect(ids(r)).not.toContain('types.d.ts')
  })

  it('语法错误文件跳过判定（不出现在清单，也不作为入口边）', () => {
    const input = makeInput(
      {
        'main.ts': `export const boot = 1\n`,
        'broken.ts': `export function {{{\n`,
      },
      ['main.ts'],
    )
    const r = detectIssues(input)
    expect(ids(r)).not.toContain('broken.ts')
  })

  it('入口集合为空：不产生确定档（整体低可信度）', () => {
    const r = detectIssues(
      makeInput(
        {
          'a.ts': `export const x = 1\n`,
          'b.ts': `export const y = 2\n`,
        },
        [],
      ),
    )
    expect(r.filter((i) => i.level === 'confirmed')).toHaveLength(0)
    expect(r.length).toBeGreaterThan(0)
  })
})
