/**
 * Share 表新增来源字段 + 拓宽 url/platform 字段
 *
 * 变更：
 * - 新增 sourceType (VARCHAR(20), NOT NULL, DEFAULT 'manual') — 区分手动发布 vs 网盘爬取
 * - 新增 taskId (CHAR(32), NULLABLE) — 关联爬取任务 ID
 * - 新增 searchQuery (VARCHAR(500), NULLABLE) — 爬取搜索关键词
 * - url: STRING(500) → STRING(1000) — 兼容更长的网盘链接
 * - platform: STRING(20) → STRING(30) — 兼容更长的平台标识
 * - 新增联合索引 idx_share_sourceType_taskId
 */

import { QueryInterface, DataTypes } from 'sequelize'

export default {
  async up(queryInterface: QueryInterface, Sequelize: typeof DataTypes): Promise<void> {
    const tableDesc = await queryInterface.describeTable('share').catch(() => null)
    if (!tableDesc) {
      console.warn('[migration 2026-08-25-001] 表 share 不存在，跳过')
      return
    }

    // 新增 sourceType 字段
    if (!tableDesc['sourceType']) {
      await queryInterface.addColumn('share', 'sourceType', {
        type: Sequelize.STRING(20),
        allowNull: false,
        defaultValue: 'manual'
      })
      console.info('[migration 2026-08-25-001] share.sourceType 添加完成')
    }

    // 新增 taskId 字段
    if (!tableDesc['taskId']) {
      await queryInterface.addColumn('share', 'taskId', {
        type: Sequelize.CHAR(32),
        allowNull: true
      })
      console.info('[migration 2026-08-25-001] share.taskId 添加完成')
    }

    // 新增 searchQuery 字段
    if (!tableDesc['searchQuery']) {
      await queryInterface.addColumn('share', 'searchQuery', {
        type: Sequelize.STRING(500),
        allowNull: true
      })
      console.info('[migration 2026-08-25-001] share.searchQuery 添加完成')
    }

    // 拓宽 url 字段
    await queryInterface.changeColumn('share', 'url', {
      type: Sequelize.STRING(1000),
      allowNull: false
    })
    console.info('[migration 2026-08-25-001] share.url 拓宽至 STRING(1000)')

    // 拓宽 platform 字段
    await queryInterface.changeColumn('share', 'platform', {
      type: Sequelize.STRING(30),
      allowNull: false
    })
    console.info('[migration 2026-08-25-001] share.platform 拓宽至 STRING(30)')

    // 新增联合索引
    await queryInterface.addIndex('share', ['sourceType', 'taskId'], {
      name: 'idx_share_sourceType_taskId'
    })
    console.info('[migration 2026-08-25-001] idx_share_sourceType_taskId 索引创建完成')
  },

  async down(queryInterface: QueryInterface): Promise<void> {
    const tableDesc = await queryInterface.describeTable('share').catch(() => null)
    if (!tableDesc) return

    await queryInterface.removeIndex('share', 'idx_share_sourceType_taskId').catch(() => {})
    await queryInterface.removeColumn('share', 'searchQuery').catch(() => {})
    await queryInterface.removeColumn('share', 'taskId').catch(() => {})
    await queryInterface.removeColumn('share', 'sourceType').catch(() => {})
    await queryInterface.changeColumn('share', 'url', { type: DataTypes.STRING(500), allowNull: false }).catch(() => {})
    await queryInterface.changeColumn('share', 'platform', { type: DataTypes.STRING(20), allowNull: false }).catch(() => {})
  }
}
