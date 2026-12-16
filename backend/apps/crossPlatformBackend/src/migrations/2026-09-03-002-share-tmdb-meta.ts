/**
 * Share 表新增 tmdbMeta 列（TMDB 影视元数据）
 *
 * 背景：2026-09-03 标题富化——用 share.title 查 TMDB 获取海报/简介/评分/类型，
 * JSON 列存储富化产物 { tmdbId, mediaType, title, posterPath, ..., retrievedAt }。
 * 详见 schema/share/Share.ts 的 TmdbMetaColumn。
 *
 * 注意：本项目启动时 initDatabase() 会 seq.sync({ alter: true })，模型已 declare 的列
 * 会自动建出；本文件为手动 Ops 执行提供幂等记录（对齐 2026-09-03-001 的惯例）。
 * ⚠️ declare 与列必须同时存在——sync alter 会删除"模型无 declare 的列"（见 2026-08-27-002 注释）。
 */

import { QueryInterface, DataTypes } from 'sequelize'

export default {
  async up(queryInterface: QueryInterface, Sequelize: typeof DataTypes): Promise<void> {
    const tableDesc = await queryInterface.describeTable('share').catch(() => null)
    if (!tableDesc) {
      console.warn('[migration 2026-09-03-002] 表 share 不存在，跳过')
      return
    }

    if (!tableDesc['tmdbMeta']) {
      await queryInterface.addColumn('share', 'tmdbMeta', {
        type: Sequelize.JSON,
        allowNull: true
      })
      console.info('[migration 2026-09-03-002] share.tmdbMeta 添加完成')
    } else {
      console.info('[migration 2026-09-03-002] share.tmdbMeta 已存在，跳过')
    }
  },

  async down(queryInterface: QueryInterface): Promise<void> {
    const tableDesc = await queryInterface.describeTable('share').catch(() => null)
    if (!tableDesc) return

    if (tableDesc['tmdbMeta']) {
      await queryInterface.removeColumn('share', 'tmdbMeta')
      console.info('[migration 2026-09-03-002] share.tmdbMeta 已删除')
    }
  }
}
