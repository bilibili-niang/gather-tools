/**
 * resume 加 viewCount 列（2026-11-12 扩展需求①公开分享）
 *
 * 背景：公开分享页 /resume/view/:id 命中后原子自增浏览量。
 *
 * 注意：initDatabase() 的 sequelize.sync() 只建新表不改列，结构变更走手写迁移（本项目惯例）。
 * 运行：cd backend/apps/crossPlatformBackend && ../../node_modules/.bin/tsx src/migrations/2026-11-12-002-resume-viewcount.ts
 */
import { QueryInterface, DataTypes } from 'sequelize'
import { createRequire } from 'node:module'

async function addViewCount(queryInterface: QueryInterface): Promise<void> {
  const desc = await queryInterface.describeTable('resume').catch(() => null)
  if (!desc) {
    console.warn('[migration 2026-11-12-002] 表 resume 不存在，跳过')
    return
  }
  if (desc.viewCount) {
    console.info('[migration 2026-11-12-002] resume.viewCount 已存在，跳过')
    return
  }
  await queryInterface.addColumn('resume', 'viewCount', {
    type: DataTypes.INTEGER,
    allowNull: false,
    defaultValue: 0,
    comment: '公开页浏览量'
  })
  console.info('[migration 2026-11-12-002] resume.viewCount 加列完成')
}

export default {
  async up(queryInterface: QueryInterface): Promise<void> {
    await addViewCount(queryInterface)
  },

  async down(queryInterface: QueryInterface): Promise<void> {
    const desc = await queryInterface.describeTable('resume').catch(() => null)
    if (desc?.viewCount) {
      await queryInterface.removeColumn('resume', 'viewCount')
    }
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
    await addViewCount(sequelize.getQueryInterface())
    console.log('迁移完成')
    await sequelize.close()
  })().catch((e: Error) => { console.error('迁移失败:', e.message); process.exit(1) })
}
