/**
 * seo_push_log.engine 枚举补 baidu（2026-11-13 SEO推送零效与日志断更修复需求）
 *
 * 背景：11-13 生产审计发现 baidu 引擎「双重死」——
 *   ① rateLimiter.ENGINE_CONFIGS 缺 baidu 桶（已在 70e9e610 补齐，模型/限流是代码侧）；
 *   ② engine 列 ENUM 与模型声明缺 baidu，日志行插入即 Data truncated 无法入库。
 *   本次为②的列结构变更；①随代码部署已生效（容器 dist 实测含 baidu 配置）。
 *
 * 注意：initDatabase() 的 sequelize.sync() 只建新表不改列，结构变更走手写迁移（本项目惯例）。
 * 运行：cd backend/apps/crossPlatformBackend && ../../node_modules/.bin/tsx src/migrations/2026-11-13-002-seo-push-log-engine-baidu.ts
 */
import { QueryInterface, DataTypes } from 'sequelize'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import path from 'node:path'

const TAG = '[migration 2026-11-13-002]'
const ENUM_VALUES = ['bing', 'indexnow', 'yandex', 'google_sitemap', 'baidu']

async function alterEngineEnum(queryInterface: QueryInterface): Promise<void> {
  const desc = await queryInterface.describeTable('seo_push_log').catch(() => null)
  if (!desc || !desc.engine) {
    console.warn(`${TAG} 表 seo_push_log 或列 engine 不存在，跳过`)
    return
  }
  const currentType = String(
    typeof desc.engine === 'object' && desc.engine !== null
      ? (desc.engine as { type?: string }).type ?? ''
      : desc.engine
  )
  if (currentType.includes("'baidu'")) {
    console.info(`${TAG} engine 已含 baidu，跳过`)
    return
  }
  await queryInterface.changeColumn('seo_push_log', 'engine', {
    type: DataTypes.ENUM(...ENUM_VALUES),
    allowNull: false,
    comment: '推送引擎'
  })
  console.info(`${TAG} engine 枚举补 baidu 完成：${ENUM_VALUES.join(',')}`)
}

export default {
  async up(queryInterface: QueryInterface): Promise<void> {
    await alterEngineEnum(queryInterface)
  },

  async down(queryInterface: QueryInterface): Promise<void> {
    // 回滚缩枚举：若表内已有 baidu 行会失败（需先清理），故回滚前自查
    const desc = await queryInterface.describeTable('seo_push_log').catch(() => null)
    const currentType = String(
      typeof desc?.engine === 'object' && desc.engine !== null
        ? (desc.engine as { type?: string }).type ?? ''
        : desc?.engine ?? ''
    )
    if (currentType.includes("'baidu'")) {
      await queryInterface.changeColumn('seo_push_log', 'engine', {
        type: DataTypes.ENUM('bing', 'indexnow', 'yandex', 'google_sitemap'),
        allowNull: false,
        comment: '推送引擎'
      })
      console.info(`${TAG} engine 枚举已回滚为 4 值`)
    }
  }
}

// 手动执行入口（无 runner，与历史迁移同惯例）
// 路径按当前脚本位置解析，不硬编码盘符（沿用 2026-11-13-001 写法）
if (require.main === module) {
  const appDir = path.resolve(__dirname, '../..')
  const appRequire = createRequire(path.join(appDir, 'package.json'))
  // 连接口径：.env.development 即生产库直连（<SERVER-IP>:23303，与 .temp 只读脚本一致），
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
    await alterEngineEnum(sequelize.getQueryInterface())
    console.log('迁移完成')
    await sequelize.close()
  })().catch((e: Error) => { console.error('迁移失败:', e.message); process.exit(1) })
}
