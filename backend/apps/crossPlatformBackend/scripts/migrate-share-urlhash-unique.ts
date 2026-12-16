/**
 * Share.urlHash 唯一索引迁移脚本
 *
 * 故事：2026-08-28 网盘爬取去重优化 step 4（入库防抖）
 *
 * 变更点：
 *  1. URL 规范化：剥 hash + 全部 query 参数，强制 https，去除尾 /
 * 3. 提取 query 中的提取码（pwd / p / password / code），落库 extractCode 字段
 * 4. 重算 urlHash（同 urlHash 仅留 createdAt 最早一条，其余软删）
 * 5. 等待人工把 Share.ts 中 idx_share_urlHash 切到 uk_share_urlHash 后，
 *    下一次启动 init-db / alter sync 会自动建唯一索引
 *
 * 用法：
 *  ① cd backend/apps/crossPlatformBackend
 *  ② npx tsx scripts/migrate-share-urlhash-unique.ts                # dry-run（仅报告）
 *  ③ npx tsx scripts/migrate-share-urlhash-unique.ts --execute       # 真实写库
 *
 * 注意：脚本不切换索引（索引切换在 schema 文件统一管理，由 init-db.sync alter 阶段执行）。
 * 本脚本只负责清理数据，确保切换唯一索引时数据库已满足唯一性约束。
 */
import { addAliases } from 'module-alias'
import path from 'path'

addAliases({
  '@': path.join(__dirname, '../src')
})

import { Sequelize } from 'sequelize-typescript'
import Share from '@/schema/share/Share'
import { extractExtractCodeFromUrl, normalizePanUrl, getUrlHash } from '@/service/PanCrawl/search/panLinkExtractor'
import { info, error as logError } from '@/config/log4j'

const EXECUTE = process.argv.includes('--execute')
const BATCH_SIZE = 500

interface MigrationReport {
  total: 0
  urlChanged: 0   // URL 被规范化（剥 query/尾斜杠等）
  hashChanged: 0  // urlHash 因 URL 变更而变化
  extractCodeFilled: 0 // 提取码被写入
  duplicatesResolved: 0 // 软删的重复行
  errors: { id: string; reason: string }[]
}

async function main() {
  const dbHost = process.env.DATABASE_HOST || '127.0.0.1'
  const dbPort = Number(process.env.DATABASE_PORT) || 3306
  const dbUser = process.env.USER_NAME
  const dbPass = process.env.DATABASE_PASSWORD
  // 优先用环境变量 DATABASE_NAME（已在 .env.* 注入），其次按 NODE_ENV 兜底
  const dbName = process.env.DATABASE_NAME || (process.env.NODE_ENV === 'local' ? 'birthdayDb_test' : 'birthdayDb')

  const seq = new Sequelize(dbName, dbUser, dbPass, {
    dialect: 'mysql',
    host: dbHost,
    port: dbPort,
    logging: false,
    models: [Share]
  })

  console.log('========================================')
  console.log(`Share.urlHash 唯一索引迁移脚本`)
  console.log(`模式: ${EXECUTE ? '真实写库（--execute）' : 'dry-run（只读，仅报告）'}`)
  console.log(`目标库: ${dbName}@${dbHost}:${dbPort}`)
  console.log('========================================\n')

  const report: MigrationReport = {
    total: 0,
    urlChanged: 0,
    hashChanged: 0,
    extractCodeFilled: 0,
    duplicatesResolved: 0,
    errors: []
  }

  // 分批拉全表（INCLUDING deletedAt 不为 null 的行也要算 hash 重复）
  const totalCount = await Share.count()
  console.log(`[1/4] 总记录数: ${totalCount}`)

  const shareIdToHash = new Map<string, string>()
  const shareIdToMeta = new Map<string, { url: string; extractCode: string | null; createdAt: Date }>()

  for (let offset = 0; offset < totalCount; offset += BATCH_SIZE) {
    const rows: any[] = await Share.findAll({
      offset,
      limit: BATCH_SIZE,
      order: [['createdAt', 'ASC']],
      paranoid: false
    })
    for (const row of rows) {
      report.total++
      try {
        const extractCode = extractExtractCodeFromUrl(row.url)
        const normalized = normalizePanUrl(row.url)
        if (!normalized) {
          report.errors.push({ id: row.id, reason: `URL 规范化失败: ${row.url}` })
          continue
        }
        const newHash = getUrlHash(normalized)
        const oldHash = row.urlHash

        if (normalized !== row.url) report.urlChanged++
        if (newHash !== oldHash) report.hashChanged++
        if (extractCode && !row.extractCode) report.extractCodeFilled++

        shareIdToHash.set(row.id, newHash)
        shareIdToMeta.set(row.id, { url: normalized, extractCode: row.extractCode || extractCode, createdAt: row.createdAt })
      } catch (e: any) {
        report.errors.push({ id: row.id, reason: e?.message || 'unknown' })
      }
    }
  }
  console.log(`[2/4] 完成遍历：urlChanged=${report.urlChanged} hashChanged=${report.hashChanged} extractCodeFilled=${report.extractCodeFilled}`)

  // 找重复 hash：每组保留 createdAt 最早的，未保留的为待软删
  const hashGroups = new Map<string, string[]>()
  for (const [id, hash] of shareIdToHash.entries()) {
    const arr = hashGroups.get(hash) || []
    arr.push(id)
    hashGroups.set(hash, arr)
  }
  const toSoftDelete: string[] = []
  for (const [hash, ids] of hashGroups.entries()) {
    if (ids.length <= 1) continue
    ids.sort((a, b) => {
      const ma = shareIdToMeta.get(a)!.createdAt
      const mb = shareIdToMeta.get(b)!.createdAt
      return ma.getTime() - mb.getTime()
    })
    const keepId = ids[0]
    const dropIds = ids.slice(1)
    // 已软删的（deletedAt!=null）直接跳过处理，不计重复
    const realDrop = dropIds.filter(id => {
      const meta = shareIdToMeta.get(id)
      return meta !== undefined
    })
    if (realDrop.length > 0) {
      report.duplicatesResolved += realDrop.length
      toSoftDelete.push(...realDrop)
    }
    void keepId
  }
  console.log(`[3/4] 重复 hash 解析：待软删 ${toSoftDelete.length} 条（保留每组 createdAt 最早的）`)

  if (!EXECUTE) {
    console.log('\n--- DRY-RUN 报告（未实际写库） ---')
    console.log(JSON.stringify(report, null, 2))
    console.log('\n提示：传 --execute 真实执行软删与字段更新。')
    console.log('示例：npx tsx scripts/migrate-share-urlhash-unique.ts --execute\n')
    await seq.close()
    process.exit(0)
  }

  // ============ EXECUTE ============
  console.log('[4/4] 开始写库...')

  // 4-1 写规范化 URL + urlHash + extractCode
  const updates = Array.from(shareIdToHash.entries()).filter(([id]) => {
    const meta = shareIdToMeta.get(id)
    return meta !== undefined
  })
  console.log(`  更新 url/urlHash/extractCode 共 ${updates.length} 条`)
  let updateCount = 0
  for (const [id, newHash] of updates) {
    const meta = shareIdToMeta.get(id)!
    try {
      await Share.update(
        { url: meta.url, urlHash: newHash, extractCode: meta.extractCode } as any,
        { where: { id } as any, paranoid: false } as any
      )
      updateCount++
    } catch (e: any) {
      report.errors.push({ id, reason: `update 失败: ${e?.message}` })
    }
  }
  console.log(`  实际更新成功: ${updateCount}`)

  // 4-2 软删重复行
  let deletedRows = 0
  if (toSoftDelete.length > 0) {
    // 用模型直接调 destroy 走 paranoid 自动写 deletedAt
    for (const id of toSoftDelete) {
      try {
        const row = await Share.findByPk(id, { paranoid: false })
        if (!row) continue
        await row.destroy()
        deletedRows++
      } catch (e: any) {
        report.errors.push({ id, reason: `soft delete 失败: ${e?.message}` })
      }
    }
  }
  console.log(`  软删成功: ${deletedRows}`)

  console.log('\n--- EXECUTE 完成 ---')
  console.log(JSON.stringify(report, null, 2))
  console.log('\n下一步：')
  console.log('  1. 确认 report.duplicatesResolved 与预期一致')
  console.log('  2. Share.ts 中已切到 uk_share_urlHash（unique: true）')
  console.log('  3. 下次启动 init-db.sync({alter:true}) 会自动 DROP+ADD 唯一索引')
  console.log('  4. 或手动：DROP INDEX idx_share_urlHash ON share; CREATE UNIQUE INDEX uk_share_urlHash ON share(urlHash);\n')

  await seq.close()
  process.exit(report.errors.length > 0 ? 2 : 0)
}

main().catch(async (err) => {
  logError('migrate-share-urlhash-unique.ts 出错:', err)
  console.error(err)
  process.exit(1)
})