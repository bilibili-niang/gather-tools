/**
 * Share 表删除发布专属列（资源管理收敛为纯爬取管线）
 *
 * 背景：用户自主发布线下线（2026-08-27 需求：.docs/08-27/资源管理收敛纯爬取管线需求.md），
 * 发布线专属字段随之清理。爬取流程从不写入这些字段，存量值均为 NULL/空。
 *
 * 变更（幂等，列不存在自动跳过）：
 * - 删除 scrapedData (JSON)   — 发布线刮削数据存储
 * - 删除 description (TEXT)   — 用户手填描述
 * - 删除 coverImage (VARCHAR 500) — 刮削/手填封面
 * - 删除 likeCount / favoriteCount / commentCount / reportCount — 互动计数列，
 *   模型 declare 已在互动下线批次移除；实测本项目 sync({alter:true}) 会删除模型中
 *   无 declare 的列，四列在多数环境已被自动删除，此处保留幂等 removeColumn 作环境兜底
 *
 * down 恢复定义：3 个发布列按本文件注释原样恢复；4 个计数列定义取自 git 历史 303105e 版 Share.ts
 * （INTEGER.UNSIGNED, allowNull: false, defaultValue: 0）
 */

import { QueryInterface, DataTypes, DataType } from 'sequelize'

const COUNT_COLUMNS = ['likeCount', 'favoriteCount', 'commentCount', 'reportCount'] as const
const PUBLISH_COLUMNS: Record<string, { type: DataType; allowNull: true }> = {
  scrapedData: { type: DataTypes.JSON, allowNull: true },
  description: { type: DataTypes.TEXT, allowNull: true },
  coverImage: { type: DataTypes.STRING(500), allowNull: true }
}

export default {
  async up(queryInterface: QueryInterface): Promise<void> {
    const tableDesc = await queryInterface.describeTable('share').catch(() => null)
    if (!tableDesc) {
      console.warn('[migration 2026-08-27-002] 表 share 不存在，跳过')
      return
    }

    for (const [column, _def] of Object.entries(PUBLISH_COLUMNS)) {
      if (tableDesc[column]) {
        await queryInterface.removeColumn('share', column)
        console.info(`[migration 2026-08-27-002] share.${column} 已删除`)
      } else {
        console.info(`[migration 2026-08-27-002] share.${column} 不存在（可能已被 alter 同步删除），跳过`)
      }
    }

    for (const column of COUNT_COLUMNS) {
      if (tableDesc[column]) {
        await queryInterface.removeColumn('share', column)
        console.info(`[migration 2026-08-27-002] share.${column} 已删除`)
      } else {
        console.info(`[migration 2026-08-27-002] share.${column} 不存在（可能已被 alter 同步删除），跳过`)
      }
    }
  },

  async down(queryInterface: QueryInterface): Promise<void> {
    const tableDesc = await queryInterface.describeTable('share').catch(() => null)
    if (!tableDesc) return

    for (const [column, _def] of Object.entries(PUBLISH_COLUMNS)) {
      if (!tableDesc[column]) {
        await queryInterface.addColumn('share', column, { type: _def.type, allowNull: true })
      }
    }
    for (const column of COUNT_COLUMNS) {
      if (!tableDesc[column]) {
        await queryInterface.addColumn('share', column, {
          type: DataTypes.INTEGER.UNSIGNED,
          allowNull: false,
          defaultValue: 0
        })
      }
    }
    console.info('[migration 2026-08-27-002] down 完成，7 列定义已恢复（数据不恢复）')
  }
}
