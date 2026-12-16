/**
 * 迁移命令行入口（2026-12-06 建立）
 *
 * 运行（在 backend/apps/crossPlatformBackend 目录）：
 *   pnpm adminBackend:migrate              # pre → sync → post（与启动流程一致）
 *   pnpm adminBackend:migrate:status       # 查看执行记录
 *   pnpm adminBackend:migrate -- --dry-run # 只打印计划
 *   pnpm adminBackend:migrate -- --down 2026-12-06-001-schema-alignment
 *
 * 生产库保护：NODE_ENV=production 必须显式加 --allow-prod。
 */

import '../bootstrap-alias'
import seq from '../config/db'
import {
  ensureMigrationTable,
  getMigrationRecords,
  migrationTableExists,
  rollbackMigration,
  runMigrations
} from './runner'

function fail(message: string): never {
  process.stderr.write(`${message}\n`)
  process.exit(1)
}

async function main(): Promise<void> {
  const args = process.argv.slice(2)

  if (process.env.NODE_ENV === 'production' && !args.includes('--allow-prod')) {
    fail('[迁移] NODE_ENV=production，需显式加 --allow-prod 才允许执行迁移')
  }

  if (args.includes('--status')) {
    if (!(await migrationTableExists(seq.getQueryInterface()))) {
      process.stdout.write('[迁移] 尚无执行记录表 schema_migrations\n')
      return
    }
    const records = await getMigrationRecords(seq.getQueryInterface())
    process.stdout.write(
      `${records.length} 条记录：\n` +
      records
        .map(record => `${record.name}\t${record.kind}\t${record.phase}\t${record.appliedAt.toISOString()}\t${record.checksum.slice(0, 12)}`)
        .join('\n') +
      '\n'
    )
    return
  }

  const downIndex = args.indexOf('--down')
  if (downIndex >= 0) {
    const name = args[downIndex + 1]
    if (!name) fail('[迁移] --down 后需给出迁移名（不含扩展名）')
    await rollbackMigration(seq, name)
    return
  }

  const dryRun = args.includes('--dry-run')
  const refreshChecksum = args.includes('--refresh-checksum')
  const pre = await runMigrations(seq, { phase: 'pre', dryRun, refreshChecksum })
  process.stdout.write(`[迁移] pre 阶段：执行 ${pre.executed.length} / 基线 ${pre.baselined.length} / 跳过 ${pre.skipped.length}\n`)

  if (!dryRun) {
    await seq.sync()
    process.stdout.write('[迁移] sequelize.sync() 完成\n')
  }

  const post = await runMigrations(seq, { phase: 'post', dryRun, refreshChecksum })
  process.stdout.write(`[迁移] post 阶段：执行 ${post.executed.length} / 基线 ${post.baselined.length} / 跳过 ${post.skipped.length}\n`)
  if (!dryRun) await ensureMigrationTable(seq.getQueryInterface())
}

main()
  .then(async () => {
    await seq.close()
    process.exit(0)
  })
  .catch(async err => {
    process.stderr.write(`[迁移] 失败：${err instanceof Error ? err.stack || err.message : String(err)}\n`)
    await seq.close().catch(() => undefined)
    process.exit(1)
  })
