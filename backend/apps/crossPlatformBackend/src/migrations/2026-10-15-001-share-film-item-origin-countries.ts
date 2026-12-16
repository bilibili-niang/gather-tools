/**
 * share_film / share_item 补 originCountries JSON 列（2026-10-15 国家筛选需求）
 *
 * 出品国家/地区 ISO 3166-1 码数组（如 ['CN','US']），来源 TMDB 详情 origin_country
 * （单一事实来源：富化/元数据刷新链路同步写入）。幂等：列已存在自动跳过。
 *
 * 注意：initDatabase() 的 sequelize.sync() 只建新表不加列，结构变更走手写迁移（本项目惯例）。
 */
import { QueryInterface, DataTypes } from 'sequelize'

export default {
  async up(queryInterface: QueryInterface): Promise<void> {
    for (const table of ['share_film', 'share_item']) {
      const desc = await queryInterface.describeTable(table).catch(() => null)
      if (!desc) {
        console.warn(`[migration 2026-10-15-001] 表 ${table} 不存在，跳过`)
        continue
      }
      if (!desc['originCountries']) {
        await queryInterface.addColumn(table, 'originCountries', {
          type: DataTypes.JSON,
          allowNull: true,
          comment: '出品国家/地区 ISO 3166-1 码数组（TMDB 详情 origin_country 单一事实来源）'
        })
        console.info(`[migration 2026-10-15-001] ${table}.originCountries 添加完成`)
      } else {
        console.info(`[migration 2026-10-15-001] ${table}.originCountries 已存在，跳过`)
      }
    }
  },

  async down(queryInterface: QueryInterface): Promise<void> {
    for (const table of ['share_film', 'share_item']) {
      const desc = await queryInterface.describeTable(table).catch(() => null)
      if (desc?.['originCountries']) await queryInterface.removeColumn(table, 'originCountries')
    }
  }
}
