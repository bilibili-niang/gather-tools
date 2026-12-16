/**
 * PanCrawl 任务配置快照字段（幂等迁移）
 *
 * 任务异步执行且支持重启恢复，cron 配置必须在任务创建时固化，避免后续配置变化影响历史任务。
 */
import { QueryInterface, DataTypes } from 'sequelize'

const COLUMNS = {
  autoImport: {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: true,
    comment: '是否自动导入（纯爬取管线兼容字段）'
  },
  categoryId: {
    type: DataTypes.CHAR(32),
    allowNull: true,
    comment: '指定导入分类 ID'
  }
} as const

export default {
  async up(queryInterface: QueryInterface): Promise<void> {
    const table = await queryInterface.describeTable('pan_crawl_task').catch(() => null)
    if (!table) return

    for (const [name, definition] of Object.entries(COLUMNS)) {
      if (table[name]) continue
      await queryInterface.addColumn('pan_crawl_task', name, definition)
    }
  },

  async down(queryInterface: QueryInterface): Promise<void> {
    const table = await queryInterface.describeTable('pan_crawl_task').catch(() => null)
    if (!table) return

    for (const name of Object.keys(COLUMNS)) {
      if (table[name]) await queryInterface.removeColumn('pan_crawl_task', name)
    }
  }
}
