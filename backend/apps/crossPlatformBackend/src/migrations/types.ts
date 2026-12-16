/**
 * 迁移框架类型定义（2026-12-06 建立）
 *
 * 背景：历史上 22 个迁移文件靠人工执行，无执行记录、无统一入口，本地库逐版本落后。
 * 本目录自此分为两类：
 *   - legacy：历史迁移，首次登记为基线（baselined），永不重放——其中 2026-07-17-001
 *     直接 createTable，不具备幂等性，重放会炸存量表。
 *   - managed：受管迁移，按文件名顺序执行，记录 checksum，禁止修改已执行文件。
 */

import type { QueryInterface } from 'sequelize'

/** 迁移执行阶段：pre 在 sequelize.sync() 之前（补列，否则 sync 建索引会失败），post 之后（生成列/FULLTEXT 等 sync 不管的结构） */
export type MigrationPhase = 'pre' | 'post'

/** 迁移模块最小契约：与历史文件现有 up/down 签名保持一致 */
export interface MigrationModule {
  up(queryInterface: QueryInterface, dataTypes: typeof import('sequelize').DataTypes): Promise<void>
  down?(queryInterface: QueryInterface, dataTypes: typeof import('sequelize').DataTypes): Promise<void>
}

/** 显式注册项：顺序即执行顺序，新增迁移必须先在此登记 */
export interface MigrationEntry {
  /** 文件名（含扩展名），同时作为 checksum 读取依据与执行记录主键 */
  file: string
  /** 迁移名（= 文件名去掉扩展名） */
  name: string
  phase: MigrationPhase
  legacy: boolean
  module: MigrationModule
}

/** schema_migrations 表的一行 */
export interface MigrationRecord {
  name: string
  checksum: string
  kind: 'legacy' | 'managed'
  phase: MigrationPhase
  appliedAt: Date
  durationMs: number
}

export interface RunSummary {
  executed: string[]
  baselined: string[]
  skipped: string[]
  total: number
}
