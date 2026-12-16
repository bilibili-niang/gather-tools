/**
 * Resume 表加 isPublic 字段（公开/私密）
 *
 * 来源：.docs/08-21/01-Resume公开接口加isPublic字段.md
 * Story: ENG-001 (Resume 公开接口加 isPublic)
 *
 * 变更：
 *   - 新增列 isPublic TINYINT NOT NULL DEFAULT 0 COMMENT '是否公开：1公开 0私密'
 *   - 新增索引 idx_resume_isPublic（公开列表查询用）
 *
 * 兼容性：
 *   - init-db.ts 已通过 seq.sync({ alter: true }) 自动加列；本迁移为手动物Ops 执行提供
 *   - 若列已存在，down() 应幂等抛错被 ops 捕获
 */

import { QueryInterface, DataTypes } from 'sequelize'

export default {
  async up(queryInterface: QueryInterface, Sequelize: typeof DataTypes): Promise<void> {
    // 1. 加列。IF NOT EXISTS 在 MySQL 8.0.29+ 才支持；为兼容性走 queryInterface.describeTable 探测
    const tableDesc = await queryInterface.describeTable('resume').catch(() => null)
    if (!tableDesc) {
      console.warn('[migration 2026-08-21-001] 表 resume 不存在，跳过（依赖 init-db.ts 先 sync）')
      return
    }
    if (tableDesc.isPublic) {
      console.info('[migration 2026-08-21-001] resume.isPublic 已存在，跳过')
    } else {
      await queryInterface.addColumn('resume', 'isPublic', {
        type: Sequelize.TINYINT,
        allowNull: false,
        defaultValue: 0,
        comment: '是否公开：1公开 0私密'
      })
      console.info('[migration 2026-08-21-001] resume.isPublic 加列完成')
    }

    // 2. 加索引
    const indexes = (await queryInterface.showIndex('resume').catch(() => [])) as Array<{ name?: string }>
    const hasIdx = indexes.some((idx) => idx.name === 'idx_resume_isPublic')
    if (!hasIdx) {
      await queryInterface.addIndex('resume', ['isPublic'], { name: 'idx_resume_isPublic' })
      console.info('[migration 2026-08-21-001] idx_resume_isPublic 索引创建完成')
    } else {
      console.info('[migration 2026-08-21-001] idx_resume_isPublic 已存在，跳过')
    }
  },

  async down(queryInterface: QueryInterface): Promise<void> {
    const indexes = (await queryInterface.showIndex('resume').catch(() => [])) as Array<{ name?: string }>
    const hasIdx = indexes.some((idx) => idx.name === 'idx_resume_isPublic')
    if (hasIdx) {
      await queryInterface.removeIndex('resume', 'idx_resume_isPublic')
    }
    const tableDesc = await queryInterface.describeTable('resume').catch(() => null)
    if (tableDesc?.isPublic) {
      await queryInterface.removeColumn('resume', 'isPublic')
    }
  }
}
