/**
 * 迁移清单：显式登记、文件名排序即执行顺序（2026-12-06 建立）
 *
 * 新增迁移必须同时做两件事：
 *   1. 在 src/migrations/ 新建 <YYYY-MM-DD-NNN>-<语义>.ts，导出 default { up, down? }
 *   2. 在本文件按文件名顺序登记（legacy: false，phase 按是否依赖 sync 选择）
 * backend/.test/.../unit/migrations/manifest-parity.test.ts 会拦截漏登记。
 *
 * legacy = true 的条目只在首次运行时登记基线，不执行：
 *   - 2026-07-17-001 直接 createTable，重放会炸存量库
 *   - 其余历史文件虽多为幂等，但历史上已手工执行，统一不重放
 * 例外：两个生成列/FULLTEXT 迁移纳入受管 post 阶段——sync 不会创建这类结构，
 * 且它们本身幂等（describeTable / information_schema 双重探测）。
 */

import m20260717 from './2026-07-17-001-share'
import m20260821 from './2026-08-21-001-resume-isPublic'
import m20260825 from './2026-08-25-001-share-source-type'
import m20260827a from './2026-08-27-001-share-link-status'
import m20260827b from './2026-08-27-002-share-drop-publish-columns'
import m20260829 from './2026-08-29-001-pan-crawl-task-config'
import m20260903a from './2026-09-03-001-share-file-tree'
import m20260903b from './2026-09-03-002-share-tmdb-meta'
import m20260907 from './2026-09-07-001-share-manual-match'
import m20260920 from './2026-09-20-001-share-film-content-type'
import m20261008 from './2026-10-08-001-share-has-tree'
import m20261015 from './2026-10-15-001-share-film-item-origin-countries'
import m20261016 from './2026-10-16-001-blog-juejin-columns'
import m20261111 from './2026-11-11-001-market-event-followups'
import m20261112a from './2026-11-12-001-resume-img-text'
import m20261112b from './2026-11-12-002-resume-viewcount'
import m20261112c from './2026-11-12-003-resume-lang'
import m20261113a from './2026-11-13-001-market-prompt-version'
import m20261113b from './2026-11-13-002-seo-push-log-engine-baidu'
import m20261113c from './2026-11-13-003-market-event-impact-direction'
import m20261119 from './2026-11-19-001-user-drop-dual-track'
import m20261203 from './2026-12-03-001-share-search-fulltext'
import m20261206 from './2026-12-06-001-schema-alignment'
import m20261209 from './2026-12-09-001-share-work-key-alias'
import m20261210 from './2026-12-10-001-share-work'
import m20261215 from './2026-12-15-001-share-linkstatus-index'
import type { MigrationEntry, MigrationModule, MigrationPhase } from './types'

/** 迁移记录表名：database-check.ts 的孤儿表清理必须将其加入保护名单 */
export const MIGRATION_TABLE = 'schema_migrations'

function entry(
  file: string,
  phase: MigrationPhase,
  legacy: boolean,
  module: MigrationModule
): MigrationEntry {
  return { file, name: file.replace(/\.(ts|js)$/, ''), phase, legacy, module }
}

/** 即执行顺序：新增条目必须追加在末尾，禁止插队（历史顺序是依赖顺序） */
export const MIGRATIONS: MigrationEntry[] = [
  entry('2026-07-17-001-share.ts', 'pre', true, m20260717 as MigrationModule),
  entry('2026-08-21-001-resume-isPublic.ts', 'pre', true, m20260821 as MigrationModule),
  entry('2026-08-25-001-share-source-type.ts', 'pre', true, m20260825 as MigrationModule),
  entry('2026-08-27-001-share-link-status.ts', 'pre', true, m20260827a as MigrationModule),
  entry('2026-08-27-002-share-drop-publish-columns.ts', 'pre', true, m20260827b as MigrationModule),
  entry('2026-08-29-001-pan-crawl-task-config.ts', 'pre', true, m20260829 as MigrationModule),
  entry('2026-09-03-001-share-file-tree.ts', 'pre', true, m20260903a as MigrationModule),
  entry('2026-09-03-002-share-tmdb-meta.ts', 'pre', true, m20260903b as MigrationModule),
  entry('2026-09-07-001-share-manual-match.ts', 'pre', true, m20260907 as MigrationModule),
  entry('2026-09-20-001-share-film-content-type.ts', 'pre', true, m20260920 as MigrationModule),
  entry('2026-10-08-001-share-has-tree.ts', 'post', false, m20261008 as MigrationModule),
  entry('2026-10-15-001-share-film-item-origin-countries.ts', 'pre', true, m20261015 as MigrationModule),
  entry('2026-10-16-001-blog-juejin-columns.ts', 'pre', true, m20261016 as MigrationModule),
  entry('2026-11-11-001-market-event-followups.ts', 'pre', true, m20261111 as MigrationModule),
  entry('2026-11-12-001-resume-img-text.ts', 'pre', true, m20261112a as MigrationModule),
  entry('2026-11-12-002-resume-viewcount.ts', 'pre', true, m20261112b as MigrationModule),
  entry('2026-11-12-003-resume-lang.ts', 'pre', true, m20261112c as MigrationModule),
  entry('2026-11-13-001-market-prompt-version.ts', 'pre', true, m20261113a as MigrationModule),
  entry('2026-11-13-002-seo-push-log-engine-baidu.ts', 'pre', true, m20261113b as MigrationModule),
  entry('2026-11-13-003-market-event-impact-direction.ts', 'pre', true, m20261113c as MigrationModule),
  entry('2026-11-19-001-user-drop-dual-track.ts', 'pre', true, m20261119 as MigrationModule),
  entry('2026-12-03-001-share-search-fulltext.ts', 'post', false, m20261203 as MigrationModule),
  entry('2026-12-06-001-schema-alignment.ts', 'pre', false, m20261206 as MigrationModule),
  entry('2026-12-09-001-share-work-key-alias.ts', 'pre', false, m20261209 as MigrationModule),
  entry('2026-12-10-001-share-work.ts', 'pre', false, m20261210 as MigrationModule),
  entry('2026-12-15-001-share-linkstatus-index.ts', 'post', false, m20261215 as MigrationModule)
]

/** 允许标记为 legacy 的历史文件白名单：新增迁移禁止再标 legacy */
export const LEGACY_FILES = new Set(MIGRATIONS.filter(e => e.legacy).map(e => e.file))
