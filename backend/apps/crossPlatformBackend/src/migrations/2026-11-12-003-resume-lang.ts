/**
 * resume 加 lang 列（2026-11-12 扩展需求⑨多语言）
 *
 * 背景：简历标记语言 zh/en，同一份内容双版本 = 两份简历记录（不做字段级翻译）。
 *
 * 注意：initDatabase() 的 sequelize.sync() 只建新表不改列，结构变更走手写迁移（本项目惯例）。
 * 运行：cd backend/apps/crossPlatformBackend && ../../node_modules/.bin/tsx src/migrations/2026-11-12-003-resume-lang.ts
 */
import { QueryInterface, DataTypes } from 'sequelize'
import { createRequire } from 'node:module'

async function addLang(queryInterface: QueryInterface): Promise<void> {
  const desc = await queryInterface.describeTable('resume').catch(() => null)
  if (!desc) {
    console.warn('[migration 2026-11-12-003] 表 resume 不存在，跳过')
    return
  }
  if (desc.lang) {
    console.info('[migration 2026-11-12-003] resume.lang 已存在，跳过')
    return
  }
  await queryInterface.addColumn('resume', 'lang', {
    type: DataTypes.STRING(8),
    allowNull: false,
    defaultValue: 'zh',
    comment: '简历语言: zh/en'
  })
  console.info('[migration 2026-11-12-003] resume.lang 加列完成')
}

export default {
  async up(queryInterface: QueryInterface): Promise<void> {
    await addLang(queryInterface)
  },

  async down(queryInterface: QueryInterface): Promise<void> {
    const desc = await queryInterface.describeTable('resume').catch(() => null)
    if (desc?.lang) {
      await queryInterface.removeColumn('resume', 'lang')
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
    await addLang(sequelize.getQueryInterface())
    console.log('迁移完成')
    await sequelize.close()
  })().catch((e: Error) => { console.error('迁移失败:', e.message); process.exit(1) })
}
