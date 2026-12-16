import { describe, expect, it } from 'vitest'
import { extractFromContent } from '../src/extract'

// B1 §7 提取规则表逐行用例（12 行）+ §8 边界
// 命名约定：default 导出 name 固定 'default'；符号 id = `${filePath}#${name}`

const sym = (r: ReturnType<typeof extractFromContent>, name: string) =>
  r.symbols.find((s) => s.name === name)

describe('B1 §7 提取规则表', () => {
  it('R1 export function → kind=function, isExported', () => {
    const r = extractFromContent('a.ts', `export function foo() {}\n`)
    expect(sym(r, 'foo')).toMatchObject({ kind: 'function', isExported: true, line: 1 })
  })

  it('R2a export const A = 1 → const', () => {
    const r = extractFromContent('a.ts', `export const A = 1\n`)
    expect(sym(r, 'A')).toMatchObject({ kind: 'const', isExported: true })
  })

  it('R2b export const [a, b] = [] 解构逐名提取', () => {
    const r = extractFromContent('a.ts', `export const [a, b] = [1, 2]\n`)
    expect(sym(r, 'a')).toBeTruthy()
    expect(sym(r, 'b')).toBeTruthy()
  })

  it('R3 export default class X / 匿名 → default', () => {
    const named = extractFromContent('a.ts', `export default class X {}\n`)
    expect(sym(named, 'default')).toMatchObject({ kind: 'default', isExported: true })
    const anon = extractFromContent('a.ts', `export default {}\n`)
    expect(sym(anon, 'default')).toMatchObject({ kind: 'default' })
  })

  it('R4 export * from 不产符号（交 B2 re-export 边）', () => {
    const r = extractFromContent('a.ts', `export * from './x'\n`)
    expect(r.symbols).toHaveLength(0)
    expect(r.imports?.some((i) => i.kind === 're-export' && i.specifier === './x')).toBe(true)
  })

  it('R5 export { a as b } 以本地名 a 建符号，别名 b 记入 imports 别名表', () => {
    const r = extractFromContent('a.ts', `const a = 1\nexport { a as b }\n`)
    expect(sym(r, 'a')).toMatchObject({ isExported: true })
    // 对外可见名为 b → 别名信息供 B2（导出别名映射）
    expect(r.exportAliases?.b).toBe('a')
  })

  it('R6 export type / interface / enum → kind=type', () => {
    const r = extractFromContent(
      'a.ts',
      `export type T = string\nexport interface I { x: number }\nexport enum E { A }\n`,
    )
    expect(sym(r, 'T')?.kind).toBe('type')
    expect(sym(r, 'I')?.kind).toBe('type')
    expect(sym(r, 'E')?.kind).toBe('type')
  })

  it('R7 未导出顶层 class → isExported=false（供 C2 下钻）', () => {
    const r = extractFromContent('a.ts', `class Foo {}\nfunction bar() {}\n`)
    expect(sym(r, 'Foo')).toMatchObject({ kind: 'class', isExported: false })
    expect(sym(r, 'bar')).toMatchObject({ kind: 'function', isExported: false })
  })

  it('R8 .d.ts 全文件 ambient 标记', () => {
    const r = extractFromContent('a.d.ts', `export declare function foo(): void\n`)
    expect(r.ambient).toBe(true)
    expect(sym(r, 'foo')).toBeTruthy()
  })

  it('R11 装饰器 @Component class X → X 正常提取，装饰器名不建符号', () => {
    const r = extractFromContent(
      'a.ts',
      `import { Component } from 'x'\n@Component\nclass X {}\n`,
    )
    expect(sym(r, 'X')).toMatchObject({ kind: 'class' })
    expect(sym(r, 'Component')).toBeUndefined()
  })

  it('R12 同名重载合并为单符号（line 取首处）', () => {
    const r = extractFromContent('a.ts', `export function f(x: string): void\nexport function f(x: number): void\n{}\n`)
    const f = r.symbols.filter((s) => s.name === 'f')
    expect(f).toHaveLength(1)
    expect(f[0]?.line).toBe(1)
  })
})

describe('B1 §8 边界', () => {
  it('语法错误文件 → parseError 记录且不抛出', () => {
    const r = extractFromContent('a.ts', `export function {{{\n`)
    expect(r.parseError).toBeTruthy()
  })

  it('空文件 → 0 符号', () => {
    const r = extractFromContent('a.ts', `// 注释\n`)
    expect(r.symbols).toHaveLength(0)
    expect(r.parseError).toBeUndefined()
  })
})

describe('B1 Vue SFC', () => {
  it('script setup：模板使用的 const 视为导出语义；宏不建符号', () => {
    const sfc = `<template><div @click="handle">{{ count }}</div></template>\n` +
      `<script setup lang="ts">\nimport { ref } from 'vue'\nconst count = ref(1)\nfunction handle() {}\nconst unused = 1\n</script>\n`
    const r = extractFromContent('Cmp.vue', sfc)
    expect(sym(r, 'count')).toMatchObject({ isExported: true })
    expect(sym(r, 'handle')).toMatchObject({ isExported: true })
    expect(sym(r, 'unused')).toMatchObject({ isExported: false })
    expect(sym(r, 'ref')).toBeUndefined()
    expect(r.templateIdentifiers).toEqual(expect.arrayContaining(['count', 'handle']))
  })

  it('defineExpose 成员等同导出语义', () => {
    const sfc = `<template><div/></template>\n` +
      `<script setup lang="ts">\nconst a = 1\nconst b = 2\ndefineExpose({ a })\n</script>\n`
    const r = extractFromContent('Cmp.vue', sfc)
    expect(sym(r, 'a')).toMatchObject({ isExported: true })
    expect(sym(r, 'b')).toMatchObject({ isExported: false })
    expect(r.exposed).toContain('a')
  })

  it('纯模板组件（无 script）→ sfcTemplateOnly', () => {
    const r = extractFromContent('Cmp.vue', `<template><div>hi</div></template>\n`)
    expect(r.sfcTemplateOnly).toBe(true)
    expect(r.symbols).toHaveLength(0)
  })
})
