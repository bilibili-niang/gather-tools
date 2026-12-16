/**
 * Share 表新增 manualMatch 列（手动匹配 TMDB 标记）
 *
 * 背景：2026-09-07 手动匹配 TMDB 功能——管理员可在后台手动指定资源的 TMDB 影片信息，
 * 手动匹配后自动匹配逻辑（enrichShareLazy / enrichShareNow / runEnrichJob）跳过该记录。
 *
 * 注意：本项目启动时 initDatabase() 会 seq.sync({ alter: true })，模型已 declare 的列
 * 会自动建出；本文件为手动 Ops 执行提供幂等记录。
 * ⚠️ declare 与列必须同时存在——sync alter 会删除"模型无 declare 的列"。
 */

import { QueryInterface, DataTypes } from 'sequelize'

export default {
  async up(queryInterface: QueryInterface, Sequelize: typeof DataTypes): Promise<void> {
    const tableDesc = await queryInterface.describeTable('share').catch(() => null)
    if (!tableDesc) {
      console.warn('[migration 2026-09-07-001] 表 share 不存在，跳过')
      return
    }

    if (!tableDesc['manualMatch']) {
      await queryInterface.addColumn('share', 'manualMatch', {
        type: Sequelize.BOOLEAN,
        allowNull: false,
        defaultValue: false,
        comment: '是否手动匹配 TMDB（true 时自动匹配逻辑跳过）'
      })
      console.info('[migration 2026-09-07-001] share.manualMatch 添加完成')
    } else {
      console.info('[migration 2026-09-07-001] share.manualMatch 已存在，跳过')
    }
  },

  async down(queryInterface: QueryInterface): Promise<void> {
    const tableDesc = await queryInterface.describeTable('share').catch(() => null)
    if (!tableDesc) return

    if (tableDesc['manualMatch']) {
      await queryInterface.removeColumn('share', 'manualMatch')
      console.info('[migration 2026-09-07-001] share.manualMatch 已删除')
    }
  }
}
