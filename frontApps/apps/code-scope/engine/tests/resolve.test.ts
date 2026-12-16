import { describe, expect, it } from 'vitest'
import { extractFromContent } from '../src/extract'
import { buildEdges, type ResolveProjectInput } from '../src/resolve'
import type { ExtractResult } from '../src/types'

// B2 §7.1 九种建边形态 + §7.2 三种动态模式 + §7.3 路径解析优先级 + §8 穿透规则

function makeProject(specs: Record<string, string>): ResolveProjectInput {
  const files = new Map<string, { content: string; extract: ExtractResult }>()
  for (const [p, content] of Object.entries(specs)) {
    files.set(p, { content, extract: extractFromContent(p, content) })
  }
  return { files, aliases: {} }
}

const edgePairs = (r: { edges: { from: string; to: string; kind: string }[] }) =>
  r.edges.map((e) => `${e.from}→${e.to}:${e.kind}`)

describe('B2 §7.1 静态建边', () => {
  it('N1 named import → 符号级边 m#a', () => {
    const r = buildEdges(
      makeProject({
        'main.ts': `import { a } from './m'\nconsole.log(a)\n`,
        'm.ts': `export const a = 1\n`,
      }),
    )
    expect(edgePairs(r)).toContain('main.ts→m.ts#a:import')
  })

  it('N2 default import → m#default', () => {
    const r = buildEdges(
      makeProject({
        'main.ts': `import X from './m'\nX\n`,
        'm.ts': `export default class X {}\n`,
      }),
    )
    expect(edgePairs(r)).toContain('main.ts→m.ts#default:import')
  })

  it('N3 namespace import → 文件级边', () => {
    const r = buildEdges(
      makeProject({
        'main.ts': `import * as ns from './m'\nns.a\n`,
        'm.ts': `export const a = 1\n`,
      }),
    )
    expect(edgePairs(r)).toContain('main.ts→m.ts:import')
  })

  it('N4 side-effect import → 文件级边', () => {
    const r = buildEdges(
      makeProject({
        'main.ts': `import './m'\n`,
        'm.ts': `export const a = 1\n`,
      }),
    )
    expect(edgePairs(r)).toContain('main.ts→m.ts:import')
  })

  it('N5 type-only import 默认计入', () => {
    const r = buildEdges(
      makeProject({
        'main.ts': `import type { T } from './m'\nconst x: T = 'a'\n`,
        'm.ts': `export type T = string\n`,
      }),
    )
    expect(edgePairs(r)).toContain('main.ts→m.ts#T:import')
  })

  it('N6 export { x } from re-export → 源符号穿透计数', () => {
    const r = buildEdges(
      makeProject({
        'main.ts': `import { x } from './barrel'\nx\n`,
        'barrel.ts': `export { x } from './real'\n`,
        'real.ts': `export const x = 1\n`,
      }),
    )
    expect(edgePairs(r)).toContain('main.ts→real.ts#x:import')
    expect(edgePairs(r)).toContain('barrel.ts→real.ts#x:re-export')
  })

  it('N7 require 解构 → 同 named', () => {
    const r = buildEdges(
      makeProject({
        'main.ts': `const { a } = require('./m')\na\n`,
        'm.ts': `export const a = 1\n`,
      }),
    )
    expect(edgePairs(r)).toContain('main.ts→m.ts#a:import')
  })

  it('N8 动态 import 字面量 → dynamic-import 边', () => {
    const r = buildEdges(
      makeProject({
        'main.ts': `async function f() { await import('./m') }\n`,
        'm.ts': `export const a = 1\n`,
      }),
    )
    expect(edgePairs(r)).toContain('main.ts→m.ts:dynamic-import')
  })

  it('N9 动态 import 变量 → 进动态证据池不建边', () => {
    const r = buildEdges(
      makeProject({
        'main.ts': `async function f(name: string) { await import(name) }\n`,
        'm.ts': `export const a = 1\n`,
      }),
    )
    expect(r.edges.filter((e) => e.kind === 'dynamic-import')).toHaveLength(0)
  })
})

describe('B2 §7.3 路径解析', () => {
  it('别名表解析（tsconfig paths 产出）', () => {
    const mp = makeProject({
      'src/main.ts': `import { a } from '@/lib/m'\na\n`,
      'src/lib/m.ts': `export const a = 1\n`,
    })
    mp.aliases = { '@': 'src' }
    const r = buildEdges(mp)
    expect(edgePairs(r)).toContain('src/main.ts→src/lib/m.ts#a:import')
  })

  it('扩展名试探：无扩展名命中 .ts', () => {
    const r = buildEdges(
      makeProject({
        'main.ts': `import './m'\n`,
        'm.ts': `export const a = 1\n`,
      }),
    )
    expect(edgePairs(r)).toContain('main.ts→m.ts:import')
  })

  it('外部包名 → external 最小记录（不建图边）', () => {
    const r = buildEdges(
      makeProject({
        'main.ts': `import { something } from 'left-pad'\nsomething\n`,
        'm.ts': `export const a = 1\n`,
      }),
    )
    expect(r.edges.filter((e) => e.to.includes('left-pad'))).toHaveLength(0)
    expect(r.externalRefs.map((e) => e.specifier)).toContain('left-pad')
  })

  it('指向不存在文件 → 未解析计数，不建边', () => {
    const r = buildEdges(
      makeProject({
        'main.ts': `import { ghost } from './nope'\nghost\n`,
        'm.ts': `export const a = 1\n`,
      }),
    )
    expect(r.unresolved).toBe(1)
    expect(edgePairs(r)).toHaveLength(0)
  })
})

describe('B2 §7.2 动态引用模式', () => {
  it('M1 对象属性字符串访问命中导出名 → 疑似证据', () => {
    const r = buildEdges(
      makeProject({
        'main.ts': `import { handlerA } from './handlers'\nconst table = { handlerA }\ntable['handlerA']\n`,
        'handlers.ts': `export function handlerA() {}\n`,
      }),
    )
    expect(r.dynamicRefs.length).toBeGreaterThan(0)
    expect(r.dynamicRefs[0]?.filePath).toBe('main.ts')
  })

  it('M2 模板字符串路径 import → 目录文件匹配', () => {
    const r = buildEdges(
      makeProject({
        'main.ts': `async function load(p: string) { return import(\`./pages/\${p}\`) }\n`,
        'pages/list.ts': `export const a = 1\n`,
      }),
    )
    expect(r.edges.filter((e) => e.to === 'pages/list.ts' && e.kind === 'dynamic-import')).toHaveLength(1)
  })

  it('M3 配置值字符串精确匹配导出名 → 疑似证据', () => {
    const r = buildEdges(
      makeProject({
        'main.ts': `const route = { component: 'UserList' }\n`,
        'views.ts': `export function UserList() {}\n`,
      }),
    )
    expect(r.dynamicRefs.some((d) => d.snippet.includes('UserList'))).toBe(true)
  })

  it('普通文案字符串不误命中（限定位置扫描）', () => {
    const r = buildEdges(
      makeProject({
        'main.ts': `const msg = 'UserList 是一个菜单文案'\nconsole.log(msg)\n`,
        'views.ts': `export function UserList() {}\n`,
      }),
    )
    expect(r.dynamicRefs).toHaveLength(0)
  })
})
