/**
 * 作品身份不可变改造（2026-12-10）
 *
 * 1. 新增 share_work 表：一行 = 一部作品，id 为不可变身份，URL /share/work/{id} 直接用它。
 * 2. share_item 加 workId 列 + 索引，全量回填（按 groupKey 去季分组，一组一个作品）。
 * 3. 回填校验通过后置 workId NOT NULL。
 *
 * ⚠️ 性能（2026-12-10 生产事故教训）：首版用「逐条 SELECT work + INSERT + UPDATE」回填 4.3 万行，
 *   12 万次 DB 往返导致后端启动卡在 pre 迁移、API 完全不可用。改为批量 SQL（INSERT...SELECT
 *   GROUP BY + 多表 UPDATE JOIN），一次往返建全部作品、一次往返回填，秒级完成。
 *
 * 幂等：每张表/列/索引先探测再建；workId 非空的行不重复回填。
 * workKey 提取用 SQL SUBSTRING 去末段季号，口径与 workKeyOfGroupKey 一致（e:/t: 键剥末段）。
 */
import { DataTypes, type QueryInterface } from 'sequelize'
import type { MigrationModule } from './types'

const WORK_TABLE = 'share_work'
const ITEM_TABLE = 'share_item'
const WORK_COL = 'workId'
const WORK_INDEX = 'idx_share_item_work'

/** groupKey 去季（去末段 :号后内容）：与 workKeyOfGroupKey 同口径 */
const WORK_KEY_EXPR =
  `SUBSTRING(groupKey, 1, LENGTH(groupKey) - LENGTH(SUBSTRING_INDEX(groupKey, ':', -1)) - 1)`

const migration: MigrationModule = {
  async up(queryInterface: QueryInterface): Promise<void> {
    const qi: any = queryInterface

    // ---- 1. 建 share_work 表 ----
    const workDesc = await qi.describeTable(WORK_TABLE).catch(() => null)
    if (!workDesc) {
      await qi.createTable(WORK_TABLE, {
        id: { type: DataTypes.CHAR(32), allowNull: false, primaryKey: true },
        kind: { type: DataTypes.STRING(10), allowNull: false, defaultValue: 'other' },
        title: { type: DataTypes.STRING(200), allowNull: false },
        canonicalKey: { type: DataTypes.STRING(191), allowNull: false },
        status: { type: DataTypes.TINYINT, allowNull: false, defaultValue: 0 },
        createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
        updatedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW }
      })
    }
    const workIndexes = (await qi.showIndex(WORK_TABLE).catch(() => [])) as Array<{ name?: string; Key_name?: string }>
    const hasWorkIdx = (n: string) => workIndexes.some(i => (i.name || i.Key_name) === n)
    if (!hasWorkIdx('idx_share_work_canonical')) {
      await qi.addIndex(WORK_TABLE, ['canonicalKey'], { name: 'idx_share_work_canonical' })
    }
    if (!hasWorkIdx('idx_share_work_status')) {
      await qi.addIndex(WORK_TABLE, ['status'], { name: 'idx_share_work_status' })
    }
    // canonicalKey 唯一：回填靠它做 JOIN，必须唯一（否则 UPDATE JOIN 一对多）
    const workDesc2 = await qi.describeTable(WORK_TABLE)
    if (!workIndexes.some(i => (i.name || i.Key_name) === 'uk_share_work_canonical')) {
      await qi.addIndex(WORK_TABLE, ['canonicalKey'], { name: 'uk_share_work_canonical', unique: true })
    }
    void workDesc2

    // ---- 2. share_item 加 workId 列 + 索引 ----
    const itemDesc = await qi.describeTable(ITEM_TABLE)
    if (!itemDesc[WORK_COL]) {
      await qi.addColumn(ITEM_TABLE, WORK_COL, {
        type: DataTypes.CHAR(32),
        allowNull: true,
        comment: '归属作品 id（share_work.id，不可变）'
      })
    }
    const itemIndexes = (await qi.showIndex(ITEM_TABLE).catch(() => [])) as Array<{ name?: string; Key_name?: string }>
    if (!itemIndexes.some(i => (i.name || i.Key_name) === WORK_INDEX)) {
      await qi.addIndex(ITEM_TABLE, [WORK_COL], { name: WORK_INDEX })
    }

    // ---- 3. 批量回填 ----
    // 3a. 一次性建作品：按 workKey 分组，每组一个 work（canonicalKey 唯一）。
    //     REPLACE(UUID(),'-','') 每行生成不同 32hex id。
    await qi.sequelize.query(
      `INSERT INTO \`${WORK_TABLE}\` (id, kind, title, canonicalKey, status, createdAt, updatedAt)
       SELECT REPLACE(UUID(),'-',''), g.kind, g.title, g.workKey, 0, NOW(), NOW()
       FROM (
         SELECT ${WORK_KEY_EXPR} AS workKey,
                MIN(kind) AS kind,
                MIN(title) AS title
         FROM \`${ITEM_TABLE}\`
         WHERE status = 0 AND (\`${WORK_COL}\` IS NULL OR \`${WORK_COL}\` = '')
           AND (groupKey LIKE 'e:%' OR groupKey LIKE 't:%')
         GROUP BY workKey
       ) g
       ON DUPLICATE KEY UPDATE id = id`
    )
    // 3b. 一次性回填 workId：条目按去季 workKey JOIN 到 share_work。
    await qi.sequelize.query(
      `UPDATE \`${ITEM_TABLE}\` si
       INNER JOIN \`${WORK_TABLE}\` sw
         ON sw.canonicalKey = ${WORK_KEY_EXPR.replace(/groupKey/g, 'si.groupKey')}
       SET si.\`${WORK_COL}\` = sw.id
       WHERE si.status = 0 AND (si.\`${WORK_COL}\` IS NULL OR si.\`${WORK_COL}\` = '')`
    )

    // ---- 4. 校验：无 work 的 item 必须为 0（非法 groupKey 的条目无法归属，中止） ----
    const orphans = (await qi.sequelize.query(
      `SELECT COUNT(*) AS c FROM \`${ITEM_TABLE}\`
        WHERE \`${WORK_COL}\` IS NULL OR \`${WORK_COL}\` = ''`,
      { type: 'SELECT' }
    )) as unknown as Array<{ c: number }>
    if (Number(orphans?.[0]?.c || 0) > 0) {
      throw new Error(
        `[2026-12-10-001] 回填校验失败：仍有 ${orphans[0].c} 个条目无法归属作品（groupKey 非 e:/t: 键）。` +
        `请人工核查后再置 NOT NULL，本次迁移未改动这些行。`
      )
    }

    // ---- 5. 校验通过后置 NOT NULL ----
    const currentDesc = await qi.describeTable(ITEM_TABLE)
    if (currentDesc[WORK_COL] && currentDesc[WORK_COL].allowNull === true) {
      await qi.changeColumn(ITEM_TABLE, WORK_COL, {
        type: DataTypes.CHAR(32),
        allowNull: false,
        comment: '归属作品 id（share_work.id，不可变）'
      })
    }
  },

  async down(queryInterface: QueryInterface): Promise<void> {
    const qi: any = queryInterface
    const itemDesc = await qi.describeTable(ITEM_TABLE).catch(() => ({}))
    if (itemDesc[WORK_COL]) await qi.removeColumn(ITEM_TABLE, WORK_COL).catch(() => undefined)
    await qi.dropTable(WORK_TABLE).catch(() => undefined)
  }
}

export default migration
