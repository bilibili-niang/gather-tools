/**
 * Share 表新增网盘链接健康状态字段
 *
 * 背景：PanCrawl 爬取的网盘链接入库时直接标记 ONLINE，从未访问链接本身。
 * 新增独立于运营状态 status 的链接检测三字段，检测由管理端接口手动触发（无定时复检）。
 *
 * 变更：
 * - 新增 linkStatus (TINYINT, NOT NULL, DEFAULT 0) — 0=未检测 / 1=有效 / 2=失效 / 3=检测异常
 * - 新增 linkCheckedAt (DATETIME, NULLABLE) — 最后一次复检时间
 * - 新增 linkCheckReason (VARCHAR(255), NULLABLE) — 判定依据原文
 *
 * 存量行为 0（未检测），加列零破坏。
 */

import { QueryInterface, DataTypes } from 'sequelize'

export default {
  async up(queryInterface: QueryInterface, Sequelize: typeof DataTypes): Promise<void> {
    const tableDesc = await queryInterface.describeTable('share').catch(() => null)
    if (!tableDesc) {
      console.warn('[migration 2026-08-27-001] 表 share 不存在，跳过')
      return
    }

    if (!tableDesc['linkStatus']) {
      await queryInterface.addColumn('share', 'linkStatus', {
        type: Sequelize.TINYINT,
        allowNull: false,
        defaultValue: 0
      })
      console.info('[migration 2026-08-27-001] share.linkStatus 添加完成')
    }

    if (!tableDesc['linkCheckedAt']) {
      await queryInterface.addColumn('share', 'linkCheckedAt', {
        type: Sequelize.DATE,
        allowNull: true
      })
      console.info('[migration 2026-08-27-001] share.linkCheckedAt 添加完成')
    }

    if (!tableDesc['linkCheckReason']) {
      await queryInterface.addColumn('share', 'linkCheckReason', {
        type: Sequelize.STRING(255),
        allowNull: true
      })
      console.info('[migration 2026-08-27-001] share.linkCheckReason 添加完成')
    }
  },

  async down(queryInterface: QueryInterface): Promise<void> {
    const tableDesc = await queryInterface.describeTable('share').catch(() => null)
    if (!tableDesc) return

    await queryInterface.removeColumn('share', 'linkCheckReason').catch(() => {})
    await queryInterface.removeColumn('share', 'linkCheckedAt').catch(() => {})
    await queryInterface.removeColumn('share', 'linkStatus').catch(() => {})
  }
}
