/**
 * Share 业务域 - 2 张表
 *
 * 来源：.docs/07-17/admin网盘资源分享数据库迁移初稿.md §3
 * Story: 1.1-db-migration
 * 2026-08-27：移除 shareTag/shareFavorite/shareLike/shareComment/shareReport 五张互动表
 *   及 share 主表的 likeCount/favoriteCount/commentCount/reportCount 冗余计数字段
 *
 * 包含表：shareCategory / share
 * 字符集：utf8mb4 / utf8mb4_unicode_ci / InnoDB
 * 主键：CHAR(32) UUID（继承 BaseModel）
 */

import { QueryInterface, DataTypes } from 'sequelize'

export default {
  async up(queryInterface: QueryInterface, Sequelize: typeof DataTypes): Promise<void> {
    // 1. shareCategory（无依赖）
    await queryInterface.createTable('shareCategory', {
      id: { type: Sequelize.CHAR(32), primaryKey: true, allowNull: false },
      name: { type: Sequelize.STRING(50), allowNull: false },
      slug: { type: Sequelize.STRING(50), allowNull: false, unique: true },
      icon: { type: Sequelize.STRING(100), allowNull: false },
      order: { type: Sequelize.INTEGER, allowNull: false, defaultValue: 0 },
      description: { type: Sequelize.STRING(500), allowNull: true },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false },
      deletedAt: { type: Sequelize.DATE, allowNull: true }
    })
    await queryInterface.addIndex('shareCategory', ['order'], { name: 'idx_shareCategory_order' })

    // 2. share（依赖 shareCategory）
    await queryInterface.createTable('share', {
      id: { type: Sequelize.CHAR(32), primaryKey: true, allowNull: false },
      userId: { type: Sequelize.CHAR(32), allowNull: false },
      title: { type: Sequelize.STRING(200), allowNull: false },
      url: { type: Sequelize.STRING(500), allowNull: false },
      platform: { type: Sequelize.STRING(20), allowNull: false },
      categoryId: { type: Sequelize.CHAR(32), allowNull: false },
      description: { type: Sequelize.TEXT, allowNull: true },
      coverImage: { type: Sequelize.STRING(500), allowNull: true },
      extractCode: { type: Sequelize.STRING(50), allowNull: true },
      scrapedData: { type: Sequelize.JSON, allowNull: true },
      status: { type: Sequelize.TINYINT, allowNull: false, defaultValue: 0 },
      viewCount: { type: Sequelize.INTEGER.UNSIGNED, allowNull: false, defaultValue: 0 },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false },
      deletedAt: { type: Sequelize.DATE, allowNull: true }
    })
    await queryInterface.addIndex('share', ['userId'], { name: 'idx_share_userId' })
    await queryInterface.addIndex('share', ['categoryId'], { name: 'idx_share_categoryId' })
    await queryInterface.addIndex('share', ['platform'], { name: 'idx_share_platform' })
    await queryInterface.addIndex('share', { fields: ['status', 'createdAt'], name: 'idx_share_status_createdAt' })
    await queryInterface.addIndex('share', { fields: ['title'], name: 'idx_share_title' })
  },

  async down(queryInterface: QueryInterface): Promise<void> {
    // 依赖反序 drop
    await queryInterface.dropTable('share')
    await queryInterface.dropTable('shareCategory')
  }
}
