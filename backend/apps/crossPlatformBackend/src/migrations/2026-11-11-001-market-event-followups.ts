/**
 * market_event_impact 补事件后验追踪列（2026-11-11 B1 需求）
 *
 * followT1/followT3/followT5：T+N 交易日标的涨跌 [{ symbol, name, changePct }]（与 targetsSnapshot 同构）；
 * followFilledAt：回填时间戳（幂等键）。回填逻辑见 MarketService.backfillEventFollowups，
 * 挂 marketOutlookBackfill job（16:30）执行。
 *
 * 注意：initDatabase() 的 sequelize.sync() 只建新表不加列，结构变更走手写迁移（本项目惯例）。
 * 运行：cd backend/apps/crossPlatformBackend && ../../node_modules/.bin/tsx src/migrations/2026-11-11-001-market-event-followups.ts
 */
import { QueryInterface, DataTypes } from 'sequelize'
import { createRequire } from 'node:module'

export default {
  async up(queryInterface: QueryInterface): Promise<void> {
    await addFollowColumns(queryInterface)
  },

  async down(queryInterface: QueryInterface): Promise<void> {
    for (const name of ['followT1', 'followT3', 'followT5', 'followFilledAt']) {
      const desc = await queryInterface.describeTable('market_event_impact').catch(() => null)
      if (desc?.[name]) await queryInterface.removeColumn('market_event_impact', name)
    }
  }
}

async function addFollowColumns(queryInterface: QueryInterface): Promise<void> {
  const desc = await queryInterface.describeTable('market_event_impact').catch(() => null)
  if (!desc) {
    console.warn('[migration 2026-11-11-001] 表 market_event_impact 不存在，跳过')
    return
  }
  const cols: Array<[string, any]> = [
    ['followT1', { type: DataTypes.JSON, allowNull: true, comment: 'T+1 交易日标的涨跌 [{symbol,name,changePct}]' }],
    ['followT3', { type: DataTypes.JSON, allowNull: true, comment: 'T+3 交易日标的涨跌' }],
    ['followT5', { type: DataTypes.JSON, allowNull: true, comment: 'T+5 交易日标的涨跌' }],
    ['followFilledAt', { type: DataTypes.DATE, allowNull: true, comment: '后验回填时间戳（幂等键）' }]
  ]
  for (const [name, def] of cols) {
    if (desc[name]) {
      console.info(`[migration 2026-11-11-001] ${name} 已存在，跳过`)
      continue
    }
    await queryInterface.addColumn('market_event_impact', name, def)
    console.info(`[migration 2026-11-11-001] ${name} 添加完成`)
  }
}

// 手动执行入口（无 runner，与历史迁移同惯例）
if (require.main === module) {
  const { readFileSync } = require('node:fs')
  const path = require('node:path')
  const appDir = process.cwd()
  const appRequire = createRequire(path.join(appDir, 'package.json'))
  const envText = readFileSync(path.join(appDir, '.env.development'), 'utf8')
  const env = Object.fromEntries(
    envText.split(/\r?\n/).filter((l: string) => /^[A-Za-z_]+=/.test(l)).map((l: string) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()])
  )
  const { Sequelize } = appRequire('sequelize')
  const sequelize = new Sequelize(env.DATABASE_NAME, env.USER_NAME, env.DATABASE_PASSWORD, {
    dialect: 'mysql', host: env.DATABASE_HOST, port: Number(env.DATABASE_PORT), logging: false
  })
  ;(async () => {
    await addFollowColumns(sequelize.getQueryInterface())
    console.log('迁移完成')
    await sequelize.close()
  })().catch((e: Error) => { console.error('迁移失败:', e.message); process.exit(1) })
}
