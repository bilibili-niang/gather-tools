/**
 * market_event_impact.direction 放宽 varchar(16) → varchar(64)
 * （2026-11-13 日报统计与定时任务日志修复实施记录 §4.2，用户拍板方案①）
 *
 * 背景：模型声明 STRING(16)、库内 varchar(16)，prompt 要求 direction ∈ 利好|利空|中性，
 * 但 LLM 不总遵守会产出自由文本——现有数据最长正好 16 字顶格
 * （`利空纳指ETF/利好地方债ETF`），一旦超出即整批 bulkCreate 报 Data too long，
 * def44 近 6 小时 6 次失败中 1 次为本项。
 *
 * 注意：initDatabase() 的 sequelize.sync() 只建新表不改列，结构变更走手写迁移（本项目惯例）。
 * 运行：cd backend/apps/crossPlatformBackend && ../../node_modules/.bin/tsx src/migrations/2026-11-13-003-market-event-impact-direction.ts
 */
import { QueryInterface, DataTypes } from 'sequelize'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import path from 'node:path'

const TAG = '[migration 2026-11-13-003]'

async function widenDirection(queryInterface: QueryInterface): Promise<void> {
  // 不 catch：describeTable 失败多为连接超时（到生产库网络抖动），
  // 吞掉会误报「表不存在」还打印「迁移完成」（2026-11-13 首跑实测踩坑）——连接类错误直接抛
  const desc = await queryInterface.describeTable('market_event_impact')
  if (!desc.direction) {
    console.warn(`${TAG} 列 direction 不存在，跳过`)
    return
  }
  const currentType = String(
    typeof desc.direction === 'object' && desc.direction !== null
      ? (desc.direction as { type?: string }).type ?? ''
      : desc.direction
  )
  if (currentType.includes('64')) {
    console.info(`${TAG} direction 已是 varchar(64)，跳过`)
    return
  }
  await queryInterface.changeColumn('market_event_impact', 'direction', {
    type: DataTypes.STRING(64),
    allowNull: false,
    comment: '利好 | 利空 | 中性（LLM 判定原文）'
  })
  console.info(`${TAG} direction 放宽完成：${currentType} → varchar(64)`)
}

export default {
  async up(queryInterface: QueryInterface): Promise<void> {
    await widenDirection(queryInterface)
  },

  async down(queryInterface: QueryInterface): Promise<void> {
    // 回滚缩回 16：表内已有 >16 字数据会失败（需先清理），故回滚前自查
    const desc = await queryInterface.describeTable('market_event_impact')
    const currentType = String(
      typeof desc?.direction === 'object' && desc.direction !== null
        ? (desc.direction as { type?: string }).type ?? ''
        : desc?.direction ?? ''
    )
    if (currentType.includes('64')) {
      await queryInterface.changeColumn('market_event_impact', 'direction', {
        type: DataTypes.STRING(16),
        allowNull: false,
        comment: '利好 | 利空 | 中性（LLM 判定原文）'
      })
      console.info(`${TAG} direction 已回滚为 varchar(16)`)
    }
  }
}

// 手动执行入口（无 runner，与历史迁移同惯例；连接口径沿用 2026-11-13-002 写法）
if (require.main === module) {
  const appDir = path.resolve(__dirname, '../..')
  const appRequire = createRequire(path.join(appDir, 'package.json'))
  // .env.development 即生产库直连（<SERVER-IP>:23303，与 .temp 只读脚本一致），
  // 可用 MIGRATION_ENV_FILE / MIGRATION_DB_HOST 等环境变量覆盖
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
    await widenDirection(sequelize.getQueryInterface())
    console.log('迁移完成')
    await sequelize.close()
  })().catch((e: Error) => { console.error('迁移失败:', e.message); process.exit(1) })
}
