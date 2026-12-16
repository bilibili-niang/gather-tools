/**
 * 本地/存量库 schema 对齐（2026-12-06，一次性补齐 + 幂等兜底）
 *
 * 背景：项目没有迁移执行器，22 个手写迁移靠人工执行；本地库相对当前模型落后：
 *   - permissions：缺 code/module/source/sortOrder/remark，type 仍是 VARCHAR(20)，
 *     且 displayName/action 为 NOT NULL 无默认值——权限收集器 upsert 新码会直接插入失败
 *   - share：缺 metaMatchStatus，url 仍是 VARCHAR(1000)（模型 2000）
 *   - share_film：缺 originCountries
 *   - resume：缺 viewCount/lang，img 仍是 VARCHAR(255)（模型要求 TEXT）
 * 另有两个生成列/FULLTEXT 结构不在模型内，由 2026-10-08-001 / 2026-12-03-001
 * 在 post 阶段补建（见 manifest.ts）。
 *
 * 权限数据采用「映射迁移」：旧 name → code、displayName → name、resource → module、
 * menu/button/api → 1/3/4，保留 id 与 role_permissions 授权关系。
 *
 * 所有操作幂等：列/索引存在即跳过；已登记的迁移不会重跑，但手工重放也安全。
 */

import { DataTypes, QueryTypes, type QueryInterface } from 'sequelize'
import type { MigrationModule } from './types'

type ColumnDef = Parameters<QueryInterface['addColumn']>[2]

/** 旧权限 type 字符串 → 新数字枚举（与 schema/permission/index.ts 的 PERMISSION_TYPE 对齐） */
export const LEGACY_TYPE_MAP = {
  menu: 1,
  section: 2,
  button: 3,
  api: 4
} as const

export const REVERSE_TYPE_MAP = {
  '1': 'menu',
  '2': 'section',
  '3': 'button',
  '4': 'api'
} as const

export function mapLegacyPermissionType(type: string): number {
  return LEGACY_TYPE_MAP[type as keyof typeof LEGACY_TYPE_MAP] ?? LEGACY_TYPE_MAP.api
}

/** 唯一索引前置校验：code 冲突必须显式报错，不能靠加 NOT NULL DEFAULT '' 蒙混过关 */
export function assertNoDuplicateCodes(rows: Array<{ code: string; c: number }> | undefined | null): void {
  if (!rows || rows.length === 0) return
  const sample = rows.slice(0, 5).map(row => `${row.code}(${row.c})`).join('、')
  throw new Error(`[迁移 2026-12-06-001] permissions.code 存在重复：${sample}；请先人工去重再执行`)
}

async function tableDesc(queryInterface: QueryInterface, table: string): Promise<Record<string, any> | null> {
  return queryInterface.describeTable(table).catch(() => null) as Promise<Record<string, any> | null>
}

async function addColumnIfMissing(
  queryInterface: QueryInterface,
  table: string,
  column: string,
  definition: ColumnDef
): Promise<boolean> {
  const desc = await tableDesc(queryInterface, table)
  if (!desc) {
    console.warn(`[迁移 2026-12-06-001] 表 ${table} 不存在，跳过 ${column}`)
    return false
  }
  if (desc[column]) return false
  await queryInterface.addColumn(table, column, definition)
  console.info(`[迁移 2026-12-06-001] ${table}.${column} 加列完成`)
  return true
}

async function ensureIndex(
  queryInterface: QueryInterface,
  table: string,
  fields: string[],
  name: string,
  unique = false
): Promise<void> {
  const indexes = (await queryInterface.showIndex(table).catch(() => [])) as Array<{ name?: string; Key_name?: string }>
  if (indexes.some(index => (index.name || index.Key_name) === name)) return
  await queryInterface.addIndex(table, fields, { name, unique })
  console.info(`[迁移 2026-12-06-001] ${table}.${name} 索引创建完成`)
}

async function alignPermissions(queryInterface: QueryInterface): Promise<void> {
  const desc = await tableDesc(queryInterface, 'permissions')
  if (!desc) {
    console.warn('[迁移 2026-12-06-001] 表 permissions 不存在，跳过')
    return
  }
  const legacyShape = /varchar/i.test(String(desc.type?.type || ''))

  // 1) 先加可空新列，避免 NOT NULL 约束挡住数据回填
  await addColumnIfMissing(queryInterface, 'permissions', 'code', {
    type: DataTypes.STRING(100), allowNull: true
  })
  await addColumnIfMissing(queryInterface, 'permissions', 'module', {
    type: DataTypes.STRING(50), allowNull: true
  })
  await addColumnIfMissing(queryInterface, 'permissions', 'source', {
    type: DataTypes.TINYINT, allowNull: false, defaultValue: 1
  })
  await addColumnIfMissing(queryInterface, 'permissions', 'sortOrder', {
    type: DataTypes.INTEGER, allowNull: false, defaultValue: 0
  })
  await addColumnIfMissing(queryInterface, 'permissions', 'remark', {
    type: DataTypes.STRING(255), allowNull: true
  })

  // 2) 数据映射：只在旧结构仍在（或新列为空）时回填，避免重放覆盖人工修正
  if (legacyShape || desc.code === undefined || desc.module === undefined || desc.sortOrder === undefined) {
    await queryInterface.sequelize.query(
      `UPDATE permissions SET code = name WHERE code IS NULL OR code = ''`
    )
    await queryInterface.sequelize.query(
      `UPDATE permissions SET module = resource WHERE module IS NULL OR module = ''`
    )
    await queryInterface.sequelize.query(
      `UPDATE permissions SET sortOrder = IFNULL(sort, 0) WHERE sortOrder IS NULL OR sortOrder = 0`
    )
    if (legacyShape) {
      for (const [legacyType, numeric] of Object.entries(LEGACY_TYPE_MAP)) {
        await queryInterface.sequelize.query(
          `UPDATE permissions SET type = :numeric WHERE type = :legacyType`,
          { replacements: { numeric: String(numeric), legacyType } }
        )
      }
    }
  }

  // 3) 唯一索引前置检查（48 行旧数据的 name 无重复，实测通过）
  // QueryTypes.SELECT 直接返回行数组（不是 [rows, meta] 元组）
  const duplicates = await queryInterface.sequelize.query(
    `SELECT code, COUNT(*) AS c FROM permissions WHERE code IS NOT NULL GROUP BY code HAVING c > 1 LIMIT 10`,
    { type: QueryTypes.SELECT }
  )
  assertNoDuplicateCodes(duplicates as Array<{ code: string; c: number }>)

  // 4) 收紧列定义到模型口径
  await queryInterface.changeColumn('permissions', 'code', {
    type: DataTypes.STRING(100), allowNull: false
  })
  await queryInterface.changeColumn('permissions', 'module', {
    type: DataTypes.STRING(50), allowNull: false
  })
  if (legacyShape) {
    await queryInterface.changeColumn('permissions', 'type', {
      type: DataTypes.TINYINT, allowNull: false, defaultValue: 1, comment: '类型：1-page 2-section 3-action 4-api'
    })
  }

  // 5) displayName → name；随后删除旧列（displayName/action NOT NULL 无默认值会阻断新权限入库）
  const afterMap = await tableDesc(queryInterface, 'permissions')
  if (afterMap?.displayName) {
    await queryInterface.sequelize.query(
      `UPDATE permissions SET name = displayName WHERE displayName IS NOT NULL AND name <> displayName`
    )
  }
  for (const column of ['displayName', 'action', 'parentId', 'resource', 'sort']) {
    if (afterMap?.[column]) await queryInterface.removeColumn('permissions', column)
  }

  await ensureIndex(queryInterface, 'permissions', ['code'], 'permissions_code_unique', true)
  await ensureIndex(queryInterface, 'permissions', ['module', 'type'], 'permissions_module_type_idx')
  console.info('[迁移 2026-12-06-001] permissions 对齐完成')
}

async function alignShare(queryInterface: QueryInterface): Promise<void> {
  const desc = await tableDesc(queryInterface, 'share')
  if (!desc) {
    console.warn('[迁移 2026-12-06-001] 表 share 不存在，跳过')
    return
  }

  const statusAdded = await addColumnIfMissing(queryInterface, 'share', 'metaMatchStatus', {
    type: DataTypes.STRING(16), allowNull: false, defaultValue: 'unmatched'
  })
  // 存量 tmdbMeta 回填派生状态（metaMatchStatusOf 的唯一口径）
  if (statusAdded || desc.metaMatchStatus === undefined) {
    await queryInterface.sequelize.query(`
      UPDATE share
      SET metaMatchStatus = CASE
        WHEN JSON_UNQUOTE(JSON_EXTRACT(tmdbMeta, '$.notFound')) = 'true' THEN 'not_found'
        ELSE 'matched'
      END
      WHERE tmdbMeta IS NOT NULL AND (metaMatchStatus IS NULL OR metaMatchStatus = 'unmatched')
    `)
  }

  const urlType = String(desc.url?.type || '')
  const matched = /varchar\((\d+)\)/i.exec(urlType)
  if (matched && Number(matched[1]) < 2000) {
    await queryInterface.changeColumn('share', 'url', {
      type: DataTypes.STRING(2000), allowNull: false, comment: '网盘链接（爬虫长链可能超 1000）'
    })
    console.info('[迁移 2026-12-06-001] share.url 扩容到 VARCHAR(2000)')
  }
}

async function alignShareFilm(queryInterface: QueryInterface): Promise<void> {
  await addColumnIfMissing(queryInterface, 'share_film', 'originCountries', {
    type: DataTypes.JSON, allowNull: true,
    comment: '出品国家/地区 ISO 3166-1 码数组（TMDB 详情 origin_country）'
  })
}

async function alignResume(queryInterface: QueryInterface): Promise<void> {
  const desc = await tableDesc(queryInterface, 'resume')
  if (!desc) {
    console.warn('[迁移 2026-12-06-001] 表 resume 不存在，跳过')
    return
  }
  await addColumnIfMissing(queryInterface, 'resume', 'viewCount', {
    type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, comment: '公开页浏览量'
  })
  await addColumnIfMissing(queryInterface, 'resume', 'lang', {
    type: DataTypes.STRING(8), allowNull: false, defaultValue: 'zh', comment: '简历语言'
  })
  if (/varchar/i.test(String(desc.img?.type || ''))) {
    await queryInterface.changeColumn('resume', 'img', {
      type: DataTypes.TEXT, allowNull: true, comment: '简历的图片 (URL 或缩略图 dataUrl)'
    })
    console.info('[迁移 2026-12-06-001] resume.img 扩容为 TEXT')
  }
}

const migration: MigrationModule = {
  async up(queryInterface: QueryInterface): Promise<void> {
    await alignPermissions(queryInterface)
    await alignShare(queryInterface)
    await alignShareFilm(queryInterface)
    await alignResume(queryInterface)
  },

  async down(queryInterface: QueryInterface): Promise<void> {
    // 回滚顺序与 up 相反；仅用于本地调试，生产不建议回滚（授权关系与新权限码会混杂）
    const resume = await tableDesc(queryInterface, 'resume')
    if (resume?.img && /text/i.test(String(resume.img.type || ''))) {
      await queryInterface.changeColumn('resume', 'img', {
        type: DataTypes.STRING(255), allowNull: true, comment: '简历的图片'
      })
    }
    for (const column of ['lang', 'viewCount']) {
      if ((await tableDesc(queryInterface, 'resume'))?.[column]) {
        await queryInterface.removeColumn('resume', column)
      }
    }

    const film = await tableDesc(queryInterface, 'share_film')
    if (film?.originCountries) await queryInterface.removeColumn('share_film', 'originCountries')

    const share = await tableDesc(queryInterface, 'share')
    if (share?.url && /varchar\(2000\)/i.test(String(share.url.type || ''))) {
      await queryInterface.changeColumn('share', 'url', {
        type: DataTypes.STRING(1000), allowNull: false
      })
    }
    if ((await tableDesc(queryInterface, 'share'))?.metaMatchStatus) {
      await queryInterface.removeColumn('share', 'metaMatchStatus')
    }

    const permissions = await tableDesc(queryInterface, 'permissions')
    if (!permissions) return
    await queryInterface.removeIndex('permissions', 'permissions_module_type_idx').catch(() => undefined)
    await queryInterface.removeIndex('permissions', 'permissions_code_unique').catch(() => undefined)

    // 恢复旧列（先可空回填，再收紧 NOT NULL）
    for (const [column, definition] of Object.entries({
      resource: { type: DataTypes.STRING(50), allowNull: true },
      sort: { type: DataTypes.INTEGER, allowNull: true, defaultValue: 0 },
      action: { type: DataTypes.STRING(20), allowNull: true, defaultValue: 'view' },
      parentId: { type: DataTypes.STRING(36), allowNull: true },
      displayName: { type: DataTypes.STRING(100), allowNull: true }
    }) as Array<[string, ColumnDef]>) {
      if (!(await tableDesc(queryInterface, 'permissions'))?.[column]) {
        await queryInterface.addColumn('permissions', column, definition)
      }
    }
    await queryInterface.sequelize.query(`
      UPDATE permissions
      SET displayName = name, resource = module, sort = sortOrder, name = code
    `)
    for (const [numeric, legacyType] of Object.entries(REVERSE_TYPE_MAP)) {
      await queryInterface.sequelize.query(
        `UPDATE permissions SET type = :legacyType WHERE type = :numeric`,
        { replacements: { legacyType, numeric } }
      )
    }
    await queryInterface.changeColumn('permissions', 'type', {
      type: DataTypes.STRING(20), allowNull: false
    })
    await queryInterface.sequelize.query(
      `UPDATE permissions SET displayName = name WHERE displayName IS NULL OR displayName = ''`
    )
    await queryInterface.changeColumn('permissions', 'displayName', {
      type: DataTypes.STRING(100), allowNull: false
    })
    await queryInterface.changeColumn('permissions', 'resource', {
      type: DataTypes.STRING(50), allowNull: false, defaultValue: ''
    })
    await queryInterface.changeColumn('permissions', 'action', {
      type: DataTypes.STRING(20), allowNull: false, defaultValue: 'view'
    })
    for (const column of ['remark', 'sortOrder', 'source', 'module', 'code']) {
      if ((await tableDesc(queryInterface, 'permissions'))?.[column]) {
        await queryInterface.removeColumn('permissions', column)
      }
    }
  }
}

export default migration
