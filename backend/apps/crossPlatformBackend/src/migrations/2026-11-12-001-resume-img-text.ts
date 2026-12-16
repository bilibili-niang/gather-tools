/**
 * resume.img 列 varchar(255) → TEXT（2026-11-12 交互优化③：真实缩略图）
 *
 * 背景：缩略图以 PNG dataUrl 持久化到 img 字段，低倍率单页约 3~10KB，
 * varchar(255) 容纳不下（strict 模式下 UPDATE 整体报 Data too long）。
 *
 * 注意：initDatabase() 的 sequelize.sync() 只建新表不改列类型，结构变更走手写迁移（本项目惯例）。
 * 运行：cd backend/apps/crossPlatformBackend && ../../node_modules/.bin/tsx src/migrations/2026-11-12-001-resume-img-text.ts
 */
import { QueryInterface, DataTypes } from 'sequelize'
import { createRequire } from 'node:module'

export default {
  async up(queryInterface: QueryInterface): Promise<void> {
    await changeToText(queryInterface)
  },

  async down(queryInterface: QueryInterface): Promise<void> {
    await queryInterface.changeColumn('resume', 'img', {
      type: DataTypes.STRING,
      allowNull: true,
      comment: '简历的图片'
    })
  }
}

async function changeToText(queryInterface: QueryInterface): Promise<void> {
  const desc = await queryInterface.describeTable('resume').catch(() => null)
  if (!desc) {
    console.warn('[migration 2026-11-12-001] 表 resume 不存在，跳过')
    return
  }
  if (desc.img && /text/i.test(desc.img.type)) {
    console.info('[migration 2026-11-12-001] resume.img 已是 TEXT，跳过')
    return
  }
  await queryInterface.changeColumn('resume', 'img', {
    type: DataTypes.TEXT,
    allowNull: true,
    comment: '简历的图片 (URL 或缩略图 dataUrl)'
  })
  console.info('[migration 2026-11-12-001] resume.img varchar(255) → TEXT 完成')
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
    await changeToText(sequelize.getQueryInterface())
    console.log('迁移完成')
    await sequelize.close()
  })().catch((e: Error) => { console.error('迁移失败:', e.message); process.exit(1) })
}
