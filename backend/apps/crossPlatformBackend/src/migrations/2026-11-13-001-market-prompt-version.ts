/**
 * market_event_impact 补 promptVersion / hitLevel 两列（2026-11-13 生产故障修复）
 *
 * 背景：生产 workflow definition 44「新闻聚合研判（15分钟批）」自 5112bd45 上线起每 15 分钟失败一次：
 *   `Unknown column 'promptVersion' in 'field list'`
 * 根因：initDatabase() 的 sequelize.sync() 只建新表不加列（见 utils/database-check.ts:32-34），
 *   5112bd45「研判深化 T0/T1/T2」给模型加了这两列却漏写迁移。.temp/schema-drift-check/drift.ts
 *   全量扫描确认：全库仅此表缺列，无其他漂移。
 *
 * - promptVersion：判定 prompt 版本（marketPromptContext.PROMPT_VERSION，命中率按版本分桶）
 * - hitLevel：幅度命中分档 strong/normal/weak/miss/flat（T+1 回填时计算）
 *
 * 注意：initDatabase() 的 sequelize.sync() 只建新表不改列，结构变更走手写迁移（本项目惯例）。
 * 运行：cd backend/apps/crossPlatformBackend && ../../node_modules/.bin/tsx src/migrations/2026-11-13-001-market-prompt-version.ts
 */
import { QueryInterface, DataTypes } from 'sequelize'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import path from 'node:path'

const TAG = '[migration 2026-11-13-001]'
const COLS: Array<[string, any]> = [
  ['promptVersion', { type: DataTypes.STRING(16), allowNull: true, comment: '判定 prompt 版本（marketPromptContext.PROMPT_VERSION）' }],
  ['hitLevel', { type: DataTypes.STRING(8), allowNull: true, comment: '幅度命中分档 strong/normal/weak/miss/flat' }]
]

async function addColumns(queryInterface: QueryInterface): Promise<void> {
  const desc = await queryInterface.describeTable('market_event_impact').catch(() => null)
  if (!desc) {
    console.warn(`${TAG} 表 market_event_impact 不存在，跳过`)
    return
  }
  for (const [name, def] of COLS) {
    if (desc[name]) {
      console.info(`${TAG} ${name} 已存在，跳过`)
      continue
    }
    await queryInterface.addColumn('market_event_impact', name, def)
    console.info(`${TAG} ${name} 添加完成`)
  }
}

export default {
  async up(queryInterface: QueryInterface): Promise<void> {
    await addColumns(queryInterface)
  },

  async down(queryInterface: QueryInterface): Promise<void> {
    const desc = await queryInterface.describeTable('market_event_impact').catch(() => null)
    for (const [name] of COLS) {
      if (desc?.[name]) await queryInterface.removeColumn('market_event_impact', name)
    }
  }
}

// 手动执行入口（无 runner，与历史迁移同惯例）
// 路径按当前脚本位置解析，不再硬编码盘符（旧迁移写死 Z:\，换机器即失效）
if (require.main === module) {
  const appDir = path.resolve(__dirname, '../..')
  const appRequire = createRequire(path.join(appDir, 'package.json'))
  // 连接口径：与 .temp 只读脚本一致默认指向生产库（本迁移即为生产故障修复），
  // 可用 MIGRATION_DB_HOST 等环境变量覆盖到本地/开发库
  const envFile = path.join(appDir, process.env.MIGRATION_ENV_FILE || '.env.development')
  const envText = readFileSync(envFile, 'utf8')
  const env = Object.fromEntries(
    envText.split(/\r?\n/).filter((l: string) => /^[A-Za-z_]+=/.test(l)).map((l: string) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()])
  )
  const host = process.env.MIGRATION_DB_HOST || env.DATABASE_HOST || ''
  const port = Number(process.env.MIGRATION_DB_PORT || env.DATABASE_PORT || 23303)
  const { Sequelize } = appRequire('sequelize')
  const sequelize = new Sequelize(env.DATABASE_NAME, env.USER_NAME, env.DATABASE_PASSWORD, {
    dialect: 'mysql', host, port, logging: false
  })
  ;(async () => {
    console.info(`${TAG} 目标 ${host}:${port}/${env.DATABASE_NAME}`)
    await addColumns(sequelize.getQueryInterface())
    console.log('迁移完成')
    await sequelize.close()
  })().catch((e: Error) => { console.error('迁移失败:', e.message); process.exit(1) })
}
