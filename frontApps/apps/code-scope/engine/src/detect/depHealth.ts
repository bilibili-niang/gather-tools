/**
 * B6 依赖健康：未使用依赖（声明零引用）+ 缺失依赖（import 未声明，warning）。
 * 规则表首版（B6 §5）：相对路径/node 内置/@types 配对/workspace:* 豁免；
 *魔法引用（eslint/vite 配置等隐式消费）豁免名单。
 */
import { readFileSync } from 'node:fs'
import * as path from 'node:path'
import type { DependencyIssueItem, DepHealthResult } from '../types'

/** 魔法引用豁免：这些包通常由工具链隐式消费，不进 package.json 代码 import 也能用 */
const MAGIC_REFERENCE_EXEMPT = [
  /^eslint(-.+)?$/,
  /^@eslintjs\/.*/,
  /^typescript$/,
  /^vite-tsconfig-paths$/,
  /^postcss(-.+)?$/,
  /^tailwindcss$/,
  /^sass$/,
  /^less$/,
  /^stylelint(-.+)?$/,
  /^prettier(-.+)?$/,
  /^vitest$/,
  /^jsdom$/,
]

const isBareSpecifier = (specifier: string): boolean =>
  !specifier.startsWith('.') && !specifier.startsWith('/') && !specifier.startsWith('#') && !specifier.startsWith('@/') && !/^[a-z]+:/i.test(specifier)

const packageNameOf = (specifier: string): string => {
  if (specifier.startsWith('@')) {
    const parts = specifier.split('/')
    return parts.length >= 2 ? `${parts[0]}/${parts[1] ?? ''}` : specifier
  }
  return specifier.split('/')[0] ?? specifier
}

const extractPackageDirName = (version: string): string =>
  // workspace:^ / workspace:* / ^1.0.0 等只是版本号，不改变包名
  version

export function detectDepHealth(
  projectRoot: string,
  externalRefs: { specifier: string; from: string; kind: string }[],
  options: { enabledRules?: string[] } = {},
): DepHealthResult {
  const enabled = options.enabledRules
  const allRules = ['unused-dep', 'missing-dep']
  const appliedRules = enabled ?? allRules

  let pkg: {
    dependencies?: Record<string, string>
    devDependencies?: Record<string, string>
    peerDependencies?: Record<string, string>
  } | null = null
  try {
    pkg = JSON.parse(readFileSync(path.join(projectRoot, 'package.json'), 'utf8'))
  } catch {
    pkg = null
  }
  if (!pkg) return { unused: [], missing: [], appliedRules }

  const declared = new Map<string, { version: string; section: 'dependencies' | 'devDependencies' }>()
  for (const [name, version] of Object.entries(pkg.dependencies ?? {})) {
    declared.set(name, { version: extractPackageDirName(version), section: 'dependencies' })
  }
  for (const [name, version] of Object.entries(pkg.devDependencies ?? {})) {
    declared.set(name, { version: extractPackageDirName(version), section: 'devDependencies' })
  }
  const peerNames = new Set(Object.keys(pkg.peerDependencies ?? {}))

  // 引用计数：bare specifier → 引用位置列表
  const refByPackage = new Map<string, { filePath: string; position: { line: number; character: number }; via: string }[]>()
  for (const ref of externalRefs) {
    if (!isBareSpecifier(ref.specifier)) continue
    if (ref.specifier.startsWith('node:')) continue
    const name = packageNameOf(ref.specifier)
    const list = refByPackage.get(name) ?? []
    list.push({ filePath: ref.from, position: { line: 0, character: 0 }, via: ref.specifier })
    refByPackage.set(name, list)
  }

  const unused: DependencyIssueItem[] = []
  const missing: DependencyIssueItem[] = []

  if (!enabled || enabled.includes('unused-dep')) {
    for (const [name, { version, section }] of declared) {
      // @types/x 配对：x 被引用即视为使用
      if (name.startsWith('@types/')) {
        const real = name.slice('@types/'.length)
        if (refByPackage.has(real) || declared.has(real)) continue
      }
      // 魔法引用豁免
      if (MAGIC_REFERENCE_EXEMPT.some((re) => re.test(name))) continue
      const refs = refByPackage.get(name)
      if (!refs || refs.length === 0) {
        unused.push({
          id: `unused-dep:${name}`,
          name,
          version,
          section,
          refs: [],
        })
      }
    }
  }

  if (!enabled || enabled.includes('missing-dep')) {
    for (const [name, refs] of refByPackage) {
      // workspace 协议包在宿主项目 dogfood 场景下由 pnpm workspace 解析，不报缺失
      const specVersion = declared.get(name)?.version ?? ''
      if (specVersion.startsWith('workspace:')) continue
      if (declared.has(name)) continue
      if (peerNames.has(name)) continue // peer 不报（B6 §5）
      if (MAGIC_REFERENCE_EXEMPT.some((re) => re.test(name))) continue
      // @types/x 引用时声明 x 或 @types/x 均可
      if (name.startsWith('@types/')) {
        const real = name.slice('@types/'.length)
        if (declared.has(real)) continue
      }
      missing.push({
        id: `missing-dep:${name}`,
        name,
        section: 'dependencies',
        refs,
      })
    }
  }

  unused.sort((a, b) => a.name.localeCompare(b.name))
  missing.sort((a, b) => a.name.localeCompare(b.name))
  return { unused, missing, appliedRules }
}
