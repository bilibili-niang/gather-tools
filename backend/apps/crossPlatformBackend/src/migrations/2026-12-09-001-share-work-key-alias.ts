/**
 * 作品键别名表（2026-12-09）
 *
 * 背景：作品详情页 URL 用 workKey（e:/t: 前缀）。t: 键是未匹配作品的标题兜底身份，
 * 管理员重新匹配到外部 ID 后主条目 groupKey 从 t: 变为 e:，旧条目还会被摘边硬删，
 * 导致用户停留在旧详情页刷新即 404（用户高频踩坑）。
 *
 * 方案：重绑事务内记录 oldWorkKey → newWorkKey；读路径在旧键查不到时沿别名链解析，
 * 老链接自动落到新作品键，不依赖标题猜测。
 */

import { DataTypes, type QueryInterface } from 'sequelize'
import type { MigrationModule } from './types'

const TABLE = 'share_work_key_alias'

const migration: MigrationModule = {
  async up(queryInterface: QueryInterface): Promise<void> {
    const desc = await queryInterface.describeTable(TABLE).catch(() => null)
    if (!desc) {
      await queryInterface.createTable(TABLE, {
        oldKey: {
          type: DataTypes.STRING(191),
          allowNull: false,
          primaryKey: true
        },
        newKey: {
          type: DataTypes.STRING(191),
          allowNull: false
        },
        createdAt: {
          type: DataTypes.DATE,
          allowNull: false,
          defaultValue: DataTypes.NOW
        }
      })
    }
    const indexes = (await queryInterface.showIndex(TABLE).catch(() => [])) as Array<{ name?: string; Key_name?: string }>
    if (!indexes.some(i => (i.name || i.Key_name) === 'idx_share_work_key_alias_new')) {
      await queryInterface.addIndex(TABLE, ['newKey'], { name: 'idx_share_work_key_alias_new' })
    }
  },

  async down(queryInterface: QueryInterface): Promise<void> {
    await queryInterface.dropTable(TABLE).catch(() => undefined)
  }
}

export default migration
