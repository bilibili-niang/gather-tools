/**
 * ShareFilm 表新增内容类型判定三列（AI 资源类型清洗 M2，.docs/09-20 需求）
 *
 * 背景：share_film.mediaType 从影视枚举（movie/tv/game）扩展为内容作品枚举
 * （+book/comic/software/course/music/other），需记录判定来源与置信度，
 * 领域差异元数据（书籍作者/出版社、volumeId 等）落 extraMeta 不强拆列。
 *
 * 注意：initDatabase() 的 sequelize.sync() 不建新列（只建新表），
 * 本文件需手动执行（幂等，可重复跑）。本地库已于 2026-09-20 由
 * .temp/ai-content-clean/apply.mts 的 ensureColumns 以等价 DDL 补列，本迁移跑时自动跳过。
 */

import { QueryInterface, DataTypes } from 'sequelize'

export default {
  async up(queryInterface: QueryInterface, Sequelize: typeof DataTypes): Promise<void> {
    const tableDesc = await queryInterface.describeTable('share_film').catch(() => null)
    if (!tableDesc) {
      console.warn('[migration 2026-09-20-001] 表 share_film 不存在，跳过')
      return
    }

    if (!tableDesc['contentTypeSource']) {
      await queryInterface.addColumn('share_film', 'contentTypeSource', {
        type: Sequelize.STRING(20),
        allowNull: true,
        comment: '内容类型判定来源：rule/llm/tmdb/anilist/bangumi/rawg/googlebooks；空=存量影视行'
      })
      console.info('[migration 2026-09-20-001] share_film.contentTypeSource 添加完成')
    } else {
      console.info('[migration 2026-09-20-001] share_film.contentTypeSource 已存在，跳过')
    }

    if (!tableDesc['contentConfidence']) {
      await queryInterface.addColumn('share_film', 'contentConfidence', {
        type: Sequelize.DOUBLE,
        allowNull: true,
        comment: '内容类型判定置信度 0~1；空=未判定'
      })
      console.info('[migration 2026-09-20-001] share_film.contentConfidence 添加完成')
    } else {
      console.info('[migration 2026-09-20-001] share_film.contentConfidence 已存在，跳过')
    }

    if (!tableDesc['extraMeta']) {
      await queryInterface.addColumn('share_film', 'extraMeta', {
        type: Sequelize.JSON,
        allowNull: true,
        comment: '领域差异元数据（书籍作者/出版社、漫画卷数等，不强拆列）'
      })
      console.info('[migration 2026-09-20-001] share_film.extraMeta 添加完成')
    } else {
      console.info('[migration 2026-09-20-001] share_film.extraMeta 已存在，跳过')
    }
  },

  async down(queryInterface: QueryInterface): Promise<void> {
    const tableDesc = await queryInterface.describeTable('share_film').catch(() => null)
    if (!tableDesc) return
    for (const col of ['extraMeta', 'contentConfidence', 'contentTypeSource']) {
      if (tableDesc[col]) {
        await queryInterface.removeColumn('share_film', col)
        console.info(`[migration 2026-09-20-001] share_film.${col} 已移除`)
      }
    }
  }
}
