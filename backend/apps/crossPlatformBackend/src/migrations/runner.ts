/**
 * 迁移执行器（2026-12-06 建立）
 *
 * 设计要点：
 *   1. 执行记录表 schema_migrations：记录 name / checksum / kind / phase / appliedAt / durationMs
 *   2. legacy 条目首次登记基线，不重放（历史迁移有的不具备幂等性）
 *   3. managed 条目执行后登记；再次启动时 checksum 变化即 fail-fast，防止"改了已执行迁移"
 *   4. 分 pre / post 两阶段：pre 补列（sync 建索引前），post 补生成列/FULLTEXT（sync 不管）
 *   5. 所有 managed 迁移必须自身幂等——MySQL DDL 隐式提交，失败重跑不能残留半截状态
 *
 * 手动入口：pnpm adminBackend:migrate（见 cli.ts）；服务启动由 database-check.ts 调用。
 */

import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { DataTypes, type QueryInterface, type Sequelize } from 'sequelize'
import { FROZEN_CHECKSUMS, frozenChecksum } from './frozen-checksums'
import { MIGRATIONS, MIGRATION_TABLE } from './manifest'
import type { MigrationEntry, MigrationPhase, MigrationRecord, RunSummary } from './types'

export type Logger = (message: string) => void

const defaultLogger: Logger = message => process.stdout.write(`${message}\n`)

/**
 * 迁移 checksum：必须与平台、运行形态（源码 tsx / 编译 node）无关，否则同一份代码
 * 在不同机器上算出不同值——Windows（CRLF）写入的记录会让 Linux 生产启动即 fail-fast
 * （2026-12-10 生产 502 事故根因）。
 *
 * 口径（唯一权威）：优先取 frozen-checksums 发布指纹（对源码做 CRLF→LF 归一后 sha256），
 * 已登记迁移在所有平台/形态得到同一个值；草稿或测试条目尚未登记基线，退回读文件并
 * 按同一 LF 口径计算。绝不再用「文件原始字节」——那是平台相关的祸根。
 */
export function checksumFor(entry: MigrationEntry): string {
  const frozen = FROZEN_CHECKSUMS[entry.file]
  if (frozen) return frozen
  const candidates = [
    path.join(__dirname, entry.file),
    path.join(__dirname, entry.file.replace(/\.ts$/, '.js'))
  ]
  const file = candidates.find(candidate => existsSync(candidate))
  const content = file ? readFileSync(file) : entry.name
  return frozenChecksum(content)
}

export async function migrationTableExists(queryInterface: QueryInterface): Promise<boolean> {
  const tables = (await queryInterface.showAllTables().catch(() => [])) as string[]
  return tables.some(table => table.toLowerCase() === MIGRATION_TABLE.toLowerCase())
}

export async function ensureMigrationTable(queryInterface: QueryInterface): Promise<void> {
  if (await migrationTableExists(queryInterface)) return
  await queryInterface.createTable(MIGRATION_TABLE, {
    name: { type: DataTypes.STRING(120), primaryKey: true, allowNull: false },
    checksum: { type: DataTypes.CHAR(64), allowNull: false },
    kind: { type: DataTypes.STRING(16), allowNull: false },
    phase: { type: DataTypes.STRING(8), allowNull: false },
    appliedAt: { type: DataTypes.DATE, allowNull: false },
    durationMs: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 }
  })
}

export async function getMigrationRecords(queryInterface: QueryInterface): Promise<MigrationRecord[]> {
  if (!(await migrationTableExists(queryInterface))) return []
  const [rows] = await queryInterface.sequelize.query(
    `SELECT name, checksum, kind, phase, appliedAt, durationMs FROM \`${MIGRATION_TABLE}\` ORDER BY name`
  )
  return rows as MigrationRecord[]
}

async function writeRecord(queryInterface: QueryInterface, record: MigrationRecord): Promise<void> {
  await queryInterface.sequelize.query(
    `INSERT INTO \`${MIGRATION_TABLE}\` (name, checksum, kind, phase, appliedAt, durationMs)
     VALUES (:name, :checksum, :kind, :phase, :appliedAt, :durationMs)`,
    {
      replacements: {
        name: record.name,
        checksum: record.checksum,
        kind: record.kind,
        phase: record.phase,
        appliedAt: record.appliedAt,
        durationMs: record.durationMs
      }
    }
  )
}

export interface RunOptions {
  /** 只跑某阶段；不传 = 全部（CLI 用），启动流程分两次调用 */
  phase?: MigrationPhase | 'all'
  /** 只打印计划，不执行、不写记录 */
  dryRun?: boolean
  /** 显式接受已执行迁移的内容变更（仅更新 checksum，不重跑） */
  refreshChecksum?: boolean
  logger?: Logger
  /** 可注入迁移集合（测试/特殊部署用）；默认取 manifest 全量 */
  entries?: MigrationEntry[]
}

/** 执行迁移；返回本次实际执行/基线登记/跳过清单 */
export async function runMigrations(sequelize: Sequelize, options: RunOptions = {}): Promise<RunSummary> {
  const log = options.logger ?? defaultLogger
  const queryInterface = sequelize.getQueryInterface()
  await ensureMigrationTable(queryInterface)

  const records = await getMigrationRecords(queryInterface)
  const byName = new Map(records.map(record => [record.name, record]))
  const phase = options.phase ?? 'all'
  const entries = (options.entries ?? MIGRATIONS).filter(entry => phase === 'all' || entry.phase === phase)

  const summary: RunSummary = { executed: [], baselined: [], skipped: [], total: entries.length }

  for (const entry of entries) {
    const checksum = checksumFor(entry)
    const existing = byName.get(entry.name)

    if (existing) {
      if (!entry.legacy && existing.checksum !== checksum) {
        // 诊断（2026-12-10）：checksum 现取发布指纹（跨平台唯一），已登记条目 checksum === frozen 恒成立。
        // 因此失配只可能是「库内记录是旧口径/草稿期值」，刷新即可；未登记基线的草稿条目才需人工确认。
        const frozen = FROZEN_CHECKSUMS[entry.file]
        const matchesRelease = !!frozen
        const expectedShort = existing.checksum.slice(0, 12)
        const actualShort = checksum.slice(0, 12)
        const diagnosis = matchesRelease
          ? `诊断：已登记发布基线（指纹 ${frozen!.slice(0, 12)}…），库内 ${expectedShort}… 为旧口径/草稿期值，属无害补档，刷新即可。`
          : `诊断：未登记发布基线，疑似草稿条目，属高风险，请人工确认 DDL 已落地。`

        if (!options.refreshChecksum) {
          throw new Error(
            `[迁移] ${entry.name}（${entry.phase}/${entry.legacy ? 'legacy' : 'managed'}）已执行且内容已变更` +
            `（期望 ${expectedShort}… / 实际 ${actualShort}…）。${diagnosis}` +
            '禁止修改已执行迁移，请新增迁移；确属草稿补档/格式化等无害改动，' +
            '先按 AGENTS.md「迁移 checksum 失配 SOP」核对 DDL 已落地，再用 --refresh-checksum 更新记录。'
          )
        }
        await queryInterface.sequelize.query(
          `UPDATE \`${MIGRATION_TABLE}\` SET checksum = :checksum WHERE name = :name`,
          { replacements: { checksum, name: entry.name } }
        )
        // 审计轨迹：明确打印每次刷新的 旧→新，杜绝无差别静默刷新（本次事故一口气刷了 4 条却无痕迹）。
        log(`[迁移] ${entry.name} checksum 已刷新：${expectedShort}… → ${actualShort}…（${matchesRelease ? '命中发布基线/草稿补档' : '偏离基线/请人工确认'}）`)
      }
      summary.skipped.push(entry.name)
      log(`[迁移] ${entry.name} 已执行，跳过`)
      continue
    }

    if (options.dryRun) {
      if (entry.legacy) summary.baselined.push(entry.name)
      else summary.executed.push(entry.name)
      log(`[迁移] ${entry.name} 待${entry.legacy ? '登记基线' : '执行'}（dry-run，未落库）`)
      continue
    }

    const startedAt = Date.now()
    if (entry.legacy) {
      log(`[迁移] ${entry.name} 登记历史基线（legacy，不重放）`)
      summary.baselined.push(entry.name)
    } else {
      log(`[迁移] ${entry.name} 执行中（${entry.phase}）`)
      await entry.module.up(queryInterface, DataTypes)
      summary.executed.push(entry.name)
      log(`[迁移] ${entry.name} 执行完成`)
    }

    await writeRecord(queryInterface, {
      name: entry.name,
      checksum,
      kind: entry.legacy ? 'legacy' : 'managed',
      phase: entry.phase,
      appliedAt: new Date(),
      durationMs: Date.now() - startedAt
    })
  }

  return summary
}

/** 回滚单个受管迁移：执行 down 并删除记录；legacy 基线禁止回滚 */
export async function rollbackMigration(
  sequelize: Sequelize,
  name: string,
  logger: Logger = defaultLogger,
  entries: MigrationEntry[] = MIGRATIONS
): Promise<void> {
  const queryInterface = sequelize.getQueryInterface()
  await ensureMigrationTable(queryInterface)
  const entry = entries.find(item => item.name === name)
  if (!entry) throw new Error(`[迁移] 未登记的迁移：${name}`)
  if (entry.legacy) throw new Error(`[迁移] ${name} 是历史基线，禁止回滚`)
  if (!entry.module.down) throw new Error(`[迁移] ${name} 未提供 down，无法回滚`)

  const records = await getMigrationRecords(queryInterface)
  if (!records.some(record => record.name === name)) {
    throw new Error(`[迁移] ${name} 尚未执行，无需回滚`)
  }

  await entry.module.down(queryInterface, DataTypes)
  await queryInterface.sequelize.query(
    `DELETE FROM \`${MIGRATION_TABLE}\` WHERE name = :name`,
    { replacements: { name } }
  )
  logger(`[迁移] ${name} 已回滚并移除执行记录`)
}
