/**
 * 失效资源清理索引（2026-12-15）
 *
 * 背景：`shareMaintain` 每 30 分钟执行 `invalidPurge`：
 *   UPDATE share SET deletedAt=... WHERE deletedAt IS NULL AND linkStatus=2
 *   AND linkCheckedAt < cutoff LIMIT 2000;
 * 生产慢日志实测 16.29s、扫描 41911 行，原计划走 PRIMARY 全表。
 *
 * 新增 (linkStatus, linkCheckedAt, deletedAt) 复合索引：等值 + 范围 + 空值过滤，
 * 让清理只触碰候选行，不再全表扫。
 *
 * 幂等：先探测索引是否存在；生产已手工建过则直接跳过。
 */
import type { QueryInterface } from 'sequelize'
import type { MigrationModule } from './types'

const TABLE = 'share'
const INDEX = 'idx_share_linkstatus_checked_deleted'

const migration: MigrationModule = {
  async up(queryInterface: QueryInterface): Promise<void> {
    const indexes = (await queryInterface.showIndex(TABLE).catch(() => [])) as Array<{
      name?: string
      Key_name?: string
    }>
    if (indexes.some((i) => (i.name || i.Key_name) === INDEX)) return
    await queryInterface.addIndex(TABLE, ['linkStatus', 'linkCheckedAt', 'deletedAt'], { name: INDEX })
  },

  async down(queryInterface: QueryInterface): Promise<void> {
    const indexes = (await queryInterface.showIndex(TABLE).catch(() => [])) as Array<{
      name?: string
      Key_name?: string
    }>
    if (!indexes.some((i) => (i.name || i.Key_name) === INDEX)) return
    await queryInterface.removeIndex(TABLE, INDEX)
  }
}

export default migration
