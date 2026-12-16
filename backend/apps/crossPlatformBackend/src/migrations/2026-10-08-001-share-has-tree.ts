/**
 * share 表补 hasTree STORED 生成列（2026-10-04 列表极致优化的档案补录，审查 2026-10-08 F2）
 *
 * 背景：HAS_TREE 公开口径（buildPublicScopeWhere / 列表 hasTree 投影）从 fileTree JSON
 * 路径双判切换为 `share.hasTree = 1` 生成列直判，消除每次全表 ~90MB 的 JSON 解析。
 * 该列 2026-10-04 由生产库手工 DDL 建立，当时未落迁移档案——新环境 initDatabase()
 * 的 sync 建表不会带此列，公开口径查询将报 Unknown column（审查 2026-10-08 定性为
 * 环境定时炸弹，本文件补档）。
 *
 * 语义：fileTree 为 NULL / $.tree 为 JSON null / JSON 'null' 字符串 → 0，否则 1。
 * 表达式与生产 information_schema.generation_expression 语义逐字对齐（_utf8mb4 前缀
 * 为 MySQL 内部存储形态，标准语义书写可省略）。
 *
 * 注意：
 * - 生成列 queryInterface.addColumn 不支持，走原始 DDL
 * - initDatabase() 的 sequelize.sync() 不会删多余列（模型未声明 hasTree 属预期：
 *   STORED 列不参与 ORM 写入，查询经 literal 引用），本迁移幂等可重复跑
 * - 生产库已有该列，跑本迁移自动跳过；仅新环境/重建库时生效
 */

import { QueryInterface, DataTypes } from 'sequelize'

const HAS_TREE_DDL = `
  ALTER TABLE share
  ADD COLUMN hasTree TINYINT(1)
  GENERATED ALWAYS AS (
    CASE
      WHEN fileTree IS NULL THEN 0
      WHEN JSON_EXTRACT(fileTree, '$.tree') IS NULL THEN 0
      WHEN IFNULL(JSON_UNQUOTE(JSON_EXTRACT(fileTree, '$.tree')), 'null') = 'null' THEN 0
      ELSE 1
    END
  ) STORED
`

export default {
  async up(queryInterface: QueryInterface, Sequelize: typeof DataTypes): Promise<void> {
    void Sequelize
    const tableDesc = await queryInterface.describeTable('share').catch(() => null)
    if (!tableDesc) {
      console.warn('[migration 2026-10-08-001] 表 share 不存在，跳过')
      return
    }

    if (!tableDesc['hasTree']) {
      await queryInterface.sequelize.query(HAS_TREE_DDL)
      console.info('[migration 2026-10-08-001] share.hasTree 生成列添加完成')
    } else {
      console.info('[migration 2026-10-08-001] share.hasTree 已存在，跳过')
    }
  },

  async down(_queryInterface: QueryInterface): Promise<void> {
    // 生成列由消费方（公开口径/列表投影）依赖，不做自动回滚；需要时手工 DROP COLUMN
    console.warn('[migration 2026-10-08-001] down 不支持自动回滚（有消费方依赖），如需回滚请手工 DROP COLUMN share.hasTree')
  }
}
