/**
 * user 表删除双轨字段 roleId / isAdmin（2026-11-19 双轨收敛，需求文档 §8.3）
 *
 * 背景：用户-角色唯一真源是 user_roles 多对多表；
 *   user.roleId（INTEGER 默认 1，与角色表 UUID 类型不兼容，从未真正写入）与
 *   user.isAdmin（BOOL，多角色语义前遗留）为旧轨字段，读路径已零依赖，物理删除。
 * 用户已拍板不考虑旧数据兼容。
 *
 * 注意：initDatabase() 的 sequelize.sync() 只建新表不改列，结构变更走手写迁移（本项目惯例）。
 * 运行：cd backend/apps/crossPlatformBackend && ../../node_modules/.bin/tsx src/migrations/2026-11-19-001-user-drop-dual-track.ts
 */
import { QueryInterface, DataTypes } from 'sequelize'
import { createRequire } from 'node:module'

async function dropDualTrackColumns(queryInterface: QueryInterface): Promise<void> {
  const desc = await queryInterface.describeTable('user').catch(() => null)
  if (!desc) {
    console.warn('[migration 2026-11-19-001] 表 user 不存在，跳过')
    return
  }
  for (const col of ['roleId', 'isAdmin']) {
    if (!desc[col]) {
      console.info(`[migration 2026-11-19-001] user.${col} 已不存在，跳过`)
      continue
    }
    await queryInterface.removeColumn('user', col)
    console.info(`[migration 2026-11-19-001] user.${col} 列删除完成`)
  }
}

export default {
  async up(queryInterface: QueryInterface): Promise<void> {
    await dropDualTrackColumns(queryInterface)
  },

  async down(queryInterface: QueryInterface): Promise<void> {
    const desc = await queryInterface.describeTable('user').catch(() => null)
    if (!desc) return
    if (!desc.roleId) {
      await queryInterface.addColumn('user', 'roleId', {
        type: DataTypes.INTEGER,
        allowNull: true,
        defaultValue: 1,
        comment: '（已废弃，仅回滚保留）旧轨角色id'
      })
    }
    if (!desc.isAdmin) {
      await queryInterface.addColumn('user', 'isAdmin', {
        type: DataTypes.BOOLEAN,
        allowNull: true,
        defaultValue: false,
        comment: '（已废弃，仅回滚保留）旧轨管理员标记'
      })
    }
  }
}

// 手动执行入口（无 runner，与历史迁移同惯例）
if (require.main === module) {
  const { readFileSync } = require('node:fs')
  const path = require('node:path')
  const appDir = process.cwd()
  const appRequire = createRequire(path.join(appDir, 'package.json'))
  const envFile = process.argv.includes('--prod') ? '.env' : '.env.development'
  const envText = readFileSync(path.join(appDir, envFile), 'utf8')
  const env = Object.fromEntries(
    envText.split(/\r?\n/).filter((l: string) => /^[A-Za-z_]+=/.test(l)).map((l: string) => [l.slice(0, l.indexOf('=')).trim(), l.slice(l.indexOf('=') + 1).trim()])
  )
  const { Sequelize } = appRequire('sequelize')
  const sequelize = new Sequelize(env.DATABASE_NAME, env.USER_NAME, env.DATABASE_PASSWORD, {
    dialect: 'mysql', host: env.DATABASE_HOST, port: Number(env.DATABASE_PORT), logging: false
  })

  ;(async () => {
    try {
      const qi = sequelize.getQueryInterface()
      await sequelize.authenticate()
      const direction = process.argv.includes('--down') ? 'down' : 'up'
      const mod: any = await import('./2026-11-19-001-user-drop-dual-track.js')
      await mod.default[direction](qi)
      console.info(`[migration 2026-11-19-001] ${direction} 完成`)
      await sequelize.close()
      process.exit(0)
    } catch (err) {
      console.error('[migration 2026-11-19-001] 失败:', err)
      await sequelize.close().catch(() => {})
      process.exit(1)
    }
  })()
}
