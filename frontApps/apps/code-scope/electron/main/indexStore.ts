/**
 * F7 索引版本迁移 + A3 缓存加载：链式迁移器注册表 + 损坏/未来版本静默重建。
 * 渲染层透明（任何场景不弹窗打断）；治理记录独立存储天然免迁移（D4）。
 */
import { existsSync, readFileSync } from 'node:fs'
import * as path from 'node:path'
import { INDEX_VERSION, type CodeIndex } from '../../engine/src/types'

export interface LoadedIndex {
  index: CodeIndex | null
  rebuildReason?: 'missing' | 'corrupt' | 'future-version' | 'migrated'
  indexVersion?: string
}

interface IndexMigrator {
  from: string
  to: string
  migrate: (index: Record<string, unknown>) => Record<string, unknown>
}

/** 迁移器注册表：from → to 链式衔接（patch 版本兼容不注册） */
const MIGRATORS: IndexMigrator[] = [
  // v1.0 → v1.1：新增 extracts 增量缓存字段（缺失即补空对象，下次扫描重建）
  {
    from: '1.0',
    to: '1.1',
    migrate: (index) => ({ ...index, extracts: {} }),
  },
]

const versionOf = (raw: Record<string, unknown>): string => String(raw.version ?? '0.0')

const versionLess = (a: string, b: string): boolean => {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < 2; i++) {
    const x = pa[i] ?? 0
    const y = pb[i] ?? 0
    if (x !== y) return x < y
  }
  return false
}

const versionEqual = (a: string, b: string): boolean => {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  return (pa[0] ?? 0) === (pb[0] ?? 0) && (pa[1] ?? 0) === (pb[1] ?? 0)
}

/** 加载项目索引：<root>/.codescope/index.json（F7 §4：缺失/损坏/未来版本→静默重建） */
export function loadIndex(projectRoot: string): LoadedIndex {
  const file = path.join(projectRoot, '.codescope', 'index.json')
  if (!existsSync(file)) return { index: null, rebuildReason: 'missing' }
  let raw: Record<string, unknown>
  try {
    raw = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
  } catch {
    return { index: null, rebuildReason: 'corrupt' }
  }
  const stored = versionOf(raw)

  // 未来版本：静默重建（不允许弹窗，F7 §4）
  if (versionLess(INDEX_VERSION, stored)) {
    return { index: null, rebuildReason: 'future-version', indexVersion: stored }
  }

  // 链式迁移（major.minor 逐级推进）
  let current = raw
  let currentVersion = stored
  for (const migrator of MIGRATORS) {
    if (currentVersion === migrator.from) {
      try {
        current = migrator.migrate(current)
        currentVersion = migrator.to
      } catch {
        return { index: null, rebuildReason: 'corrupt', indexVersion: stored }
      }
    }
  }
  if (!versionEqual(currentVersion, INDEX_VERSION)) {
    // 无迁移链可达 → 静默重建
    return { index: null, rebuildReason: 'corrupt', indexVersion: stored }
  }

  // 结构断言：关键字段缺失视为损坏
  if (
    typeof current.files !== 'object' ||
    typeof current.symbols !== 'object' ||
    !Array.isArray(current.edges)
  ) {
    return { index: null, rebuildReason: 'corrupt', indexVersion: stored }
  }
  return { index: current as unknown as CodeIndex, indexVersion: stored }
}

/** hasIndex：项目内 .codescope/index.json 是否存在（E3 三分支切换判定） */
export function projectHasIndex(projectRoot: string): boolean {
  return existsSync(path.join(projectRoot, '.codescope', 'index.json'))
}
