/**
 * Share 表新增 fileTree 列（网盘分享内容文件树）
 *
 * 背景：2026-09-03 爬取管线升级——落库时探测分享真实内容（标题 + 文件夹结构），
 * 需要 JSON 列存储探测产物 { version, tree, fileCount, totalSize, probedAt, truncated }。
 * 详见 schema/share/Share.ts 的 FileTreeColumn。
 *
 * 注意：本项目启动时 initDatabase() 会 seq.sync({ alter: true })，模型已 declare 的列
 * 会自动建出；本文件为手动 Ops 执行提供幂等记录（对齐 2026-08-21-001 的惯例）。
 * ⚠️ declare 与列必须同时存在——sync alter 会删除"模型无 declare 的列"（见 2026-08-27-002 注释）。
 */

import { QueryInterface, DataTypes } from 'sequelize'

export default {
  async up(queryInterface: QueryInterface, Sequelize: typeof DataTypes): Promise<void> {
    const tableDesc = await queryInterface.describeTable('share').catch(() => null)
    if (!tableDesc) {
      console.warn('[migration 2026-09-03-001] 表 share 不存在，跳过')
      return
    }

    if (!tableDesc['fileTree']) {
      await queryInterface.addColumn('share', 'fileTree', {
        type: Sequelize.JSON,
        allowNull: true
      })
      console.info('[migration 2026-09-03-001] share.fileTree 添加完成')
    } else {
      console.info('[migration 2026-09-03-001] share.fileTree 已存在，跳过')
    }
  },

  async down(queryInterface: QueryInterface): Promise<void> {
    const tableDesc = await queryInterface.describeTable('share').catch(() => null)
    if (!tableDesc) return

    if (tableDesc['fileTree']) {
      await queryInterface.removeColumn('share', 'fileTree')
      console.info('[migration 2026-09-03-001] share.fileTree 已删除')
    }
  }
}
