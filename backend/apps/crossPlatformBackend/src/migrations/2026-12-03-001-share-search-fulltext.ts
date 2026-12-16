/**
 * share 表补 originalTitle 生成列 + ngram FULLTEXT 索引（2026-12-03 搜索性能优化）
 *
 * 背景：管理端 keyword 搜索（title LIKE '%kw%' OR JSON_EXTRACT(tmdbMeta,'$.originalTitle') LIKE '%kw%'）
 * 生产实测 4~6s——LIKE 双侧通配符无法用 B-Tree 索引，且 ORDER BY createdAt 对 545MB 胖行
 * filesort。FULLTEXT 是 MySQL 侧唯一能加速 '%kw%' 子串匹配的索引形态。
 *
 * 变更：
 *   1) 生成列 originalTitle = JSON_UNQUOTE(JSON_EXTRACT(tmdbMeta,'$.originalTitle'))，
 *      把 JSON 里的外文原名物化为真实列，使 FULLTEXT 可覆盖（FULLTEXT 不能直接索引 JSON 表达式）。
 *   2) FULLTEXT 索引 ft_share_title_original (title, originalTitle) WITH PARSER ngram。
 *
 * 语义：ngram 按 2 字分词；短语 MATCH AGAINST ('"kw"' IN BOOLEAN MODE) 与 LIKE '%kw%'
 * 结果集逐字一致（生产 42k 行对 5 组关键词实测零差异）。单字符关键词 ngram 无法成词，
 * 由调用方降级 LIKE（见 buildShareListWhere 的 keyword 分支）。
 *
 * 注意：
 * - 生成列 queryInterface.addColumn 不支持，走原始 DDL（同 2026-10-08-001 hasTree 惯例）
 * - initDatabase() 的 sync() 不会删多余列（生成列不进模型，查询经 literal 引用）
 * - 生产库已于 2026-12-03 手工执行本 DDL（生成列物化 40919/42609 行），本迁移幂等补档：
 *   存量环境跳过，新环境/重建库生效
 * - 回滚：DROP INDEX ft_share_title_original + DROP COLUMN originalTitle（有消费方依赖，不做自动回滚）
 */

const GEN_COL_DDL = `
  ALTER TABLE share
  ADD COLUMN originalTitle VARCHAR(200)
  GENERATED ALWAYS AS (JSON_UNQUOTE(JSON_EXTRACT(tmdbMeta, '$.originalTitle'))) STORED
  AFTER title
`

const FULLTEXT_DDL = `
  ALTER TABLE share
  ADD FULLTEXT INDEX ft_share_title_original (title, originalTitle) WITH PARSER ngram
`

export default {
  async up(queryInterface: any, Sequelize: any): Promise<void> {
    void Sequelize
    const tableDesc = await queryInterface.describeTable('share').catch(() => null)
    if (!tableDesc) {
      console.warn('[migration 2026-12-03-001] 表 share 不存在，跳过')
      return
    }

    if (!tableDesc['originalTitle']) {
      await queryInterface.sequelize.query(GEN_COL_DDL)
      console.info('[migration 2026-12-03-001] share.originalTitle 生成列添加完成')
    } else {
      console.info('[migration 2026-12-03-001] share.originalTitle 已存在，跳过')
    }

    const [idxRows] = await queryInterface.sequelize.query(`
      SELECT INDEX_NAME FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'share'
        AND INDEX_NAME = 'ft_share_title_original'
      GROUP BY INDEX_NAME
    `)
    if (!(idxRows as any[]).length) {
      await queryInterface.sequelize.query(FULLTEXT_DDL)
      console.info('[migration 2026-12-03-001] ft_share_title_original FULLTEXT 索引添加完成')
    } else {
      console.info('[migration 2026-12-03-001] ft_share_title_original 已存在，跳过')
    }
  },

  async down(queryInterface: any): Promise<void> {
    await queryInterface.sequelize.query('ALTER TABLE share DROP INDEX ft_share_title_original')
    await queryInterface.sequelize.query('ALTER TABLE share DROP COLUMN originalTitle')
    console.info('[migration 2026-12-03-001] 搜索 FULLTEXT 索引与生成列已回滚')
  }
}
