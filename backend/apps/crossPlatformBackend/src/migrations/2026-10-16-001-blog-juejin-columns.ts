/**
 * blog 对齐掘金改造：blog_article 加列（2026-10-16）
 *
 * category/likeCount/commentCount/favoritedCount/wordCount + 分类组合索引。
 * 新表（blog_tag/blog_article_tag/blog_comment/blog_user_action）由 initDatabase
 * sync 建缺失新表自动创建，不在本迁移内。幂等：列/索引已存在自动跳过。
 */
import { QueryInterface, DataTypes } from 'sequelize'

const COLUMNS: Array<{ name: string; def: string }> = [
  { name: 'category', def: "VARCHAR(50) NOT NULL DEFAULT '' COMMENT '分类 key（字典 blogEnums）'" },
  { name: 'likeCount', def: 'INT NOT NULL DEFAULT 0' },
  { name: 'commentCount', def: 'INT NOT NULL DEFAULT 0' },
  { name: 'favoritedCount', def: 'INT NOT NULL DEFAULT 0' },
  { name: 'wordCount', def: "INT NOT NULL DEFAULT 0 COMMENT '字数（保存时计算）'" },
]

export default {
  async up(queryInterface: QueryInterface): Promise<void> {
    const desc = await queryInterface.describeTable('blog_article').catch(() => null)
    if (!desc) {
      console.warn('[migration 2026-10-16-001] 表 blog_article 不存在，跳过')
      return
    }
    for (const col of COLUMNS) {
      if (!desc[col.name]) {
        await queryInterface.sequelize.query(`ALTER TABLE blog_article ADD COLUMN ${col.name} ${col.def}`)
        console.info(`[migration 2026-10-16-001] blog_article.${col.name} 添加完成`)
      } else {
        console.info(`[migration 2026-10-16-001] blog_article.${col.name} 已存在，跳过`)
      }
    }
    // 分类组合索引（幂等：查 information_schema）
    const indexes: any = await queryInterface.sequelize.query(
      "SELECT INDEX_NAME FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'blog_article' AND INDEX_NAME = 'idx_blog_article_category'",
      { type: (queryInterface.sequelize as any).QueryTypes.SELECT },
    )
    if (!indexes.length) {
      await queryInterface.addIndex('blog_article', ['category', 'status', 'publishedAt'], {
        name: 'idx_blog_article_category',
      })
      console.info('[migration 2026-10-16-001] idx_blog_article_category 创建完成')
    } else {
      console.info('[migration 2026-10-16-001] idx_blog_article_category 已存在，跳过')
    }
    void DataTypes
  },

  async down(queryInterface: QueryInterface): Promise<void> {
    await queryInterface.removeIndex('blog_article', 'idx_blog_article_category').catch(() => undefined)
    for (const col of COLUMNS) {
      await queryInterface.removeColumn('blog_article', col.name).catch(() => undefined)
    }
  },
}
