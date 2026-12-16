/**
 * 方案 B（逐个执行版）：TMDB 上映 90 天+ 影片目录 → 逐片走生产链路爬取入库
 *
 * 设计（用户拍板）：不批量灌任务，逐个关键词调用项目现有方法执行、逐条写库、全程结构化日志可回看：
 *   - 搜索：panCrawlService.searchPanLinks(title, '网盘')（= runTask 主循环同款：UAPI 搜索 + 页面探索线 + extractPanLinks）
 *   - 入库：panCrawlService.persistResource(taskId, ...)（= 生产同款：验活 → titleMatcher/TMDB 匹配 →
 *          share.create（linkStatus/fileTree/tmdbMeta/标签一次写齐）→ urlHash 去重）
 *   - 任务行：启动时 createTask 建真实任务行（manual/running），每片处理后 updateTask 推进统计，
 *     后台任务列表页可见完整现场；脚本中断任务行停在 running，可由 cron 僵尸兜底标失败
 *   - 失败回看：逐片 try/catch，失败写 failed.log（片名 + 错误 + 时间），errorMessage 进任务行
 *   - 断点续跑：keywordRepo.findRecentUsed(10) 冷却集——已搜过的片名自动跳过（与管线冷却同口径）
 *   - 库存过滤（2026-09-14 用户拍板）：片单名先查 share 表——title 归一化命中或 tmdbMeta.tmdbId 命中
 *     （限 source=tmdb/缺省 且 mediaType 对齐，防 anilist/game 等外部 id 撞号）的片子直接跳过，不再搜索
 *
 * 运行：cd backend/apps/crossPlatformBackend && npx tsx --tsconfig tsconfig.json ../../../.temp/tmdb-foreign-movie-demo/ingest-batch.mts [片数] [批大小]
 *   片数默认 3000（上限 5000）；批大小默认 50（每批一个任务行，批间失败互不拖累）
 */
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { resolve, dirname } from 'node:path'

// 位置自适应：脚本可放 .temp/tmdb-foreign-movie-demo/（相对 app 三级）或服务器 backend/apps/crossPlatformBackend/scripts/（一级）。
// 以「含 src/config/db.ts 的目录」为准，两种位置都命中 app 根
function findAppRoot(): string {
  const scriptDir = import.meta.url ? dirname(fileURLToPath(import.meta.url)) : process.cwd()
  const candidates: string[] = []
  let dir = scriptDir
  for (let i = 0; i < 6; i++) {
    candidates.push(resolve(dir, 'backend/apps/crossPlatformBackend'), resolve(dir, 'apps/crossPlatformBackend'), dir)
    dir = dirname(dir)
  }
  for (const c of candidates) {
    if (fs.existsSync(resolve(c, 'src/config/db.ts'))) return c
  }
  throw new Error(`找不到 crossPlatformBackend 根（脚本目录 ${scriptDir}，未命中 src/config/db.ts）`)
}
const APP_ROOT = findAppRoot()
const requireApp = createRequire(resolve(APP_ROOT, 'package.json'))
requireApp('dotenv').config({ path: resolve(APP_ROOT, '.env') })

// 位置无关的 app 模块加载器：rel 支持 '../../backend/apps/crossPlatformBackend/src/...'（历史写法）或 'src/...'（相对 APP_ROOT）
const fileUrl = (rel: string) => {
  const m = rel.match(/crossPlatformBackend\/(src\/.+)$/)
  return pathToFileURL(resolve(APP_ROOT, m ? m[1] : rel))
}


requireApp('dotenv').config({ path: resolve(APP_ROOT, '.env') })

/** 目录类型：tv（默认，用户主诉求：国外电视剧）| movie */
const CATALOG_TYPE = (process.argv[6] || 'tv').toLowerCase()
const TOTAL = Math.min(5000, Math.max(20, Number(process.argv[2] || 3000)))
const BATCH_SIZE = Math.min(100, Math.max(10, Number(process.argv[3] || 50)))
/** 连续 N 批零导入熔断 */
const EMPTY_BATCH_ABORT = 3
/** 每片最多入库链接数（searchPanLinks 默认 8，与 runTask 一致） */
const MAX_LINKS_PER_MOVIE = 8
/** 片间隔（防风控；入库链路自身还有验活等请求，留足余量） */
const MOVIE_INTERVAL_MS = 2000

const { panCrawlService } = await import(
  fileUrl('../../backend/apps/crossPlatformBackend/src/service/PanCrawl/PanCrawlService.ts')
)
const { default: PanCrawlTaskRepository } = await import(
  fileUrl('../../backend/apps/crossPlatformBackend/src/repository/PanCrawlTaskRepository.ts')
)
const { default: KeywordRepository, normalizeTitle } = await import(
  fileUrl('../../backend/apps/crossPlatformBackend/src/repository/KeywordRepository.ts')
)
const tmdb = (await import(
  fileUrl('../../backend/apps/crossPlatformBackend/src/service/Share/TmdbMetaService/index.ts')
)).tmdbMetaService
const { DESKTOP_UA } = await import(
  fileUrl('../../backend/apps/crossPlatformBackend/src/utils/httpFetch.ts')
)
const { extractPanLinks } = await import(
  fileUrl('../../backend/apps/crossPlatformBackend/src/service/PanCrawl/search/panLinkExtractor.ts')
)

const taskRepo = new PanCrawlTaskRepository()
const keywordRepo = new KeywordRepository()
const FAILED_LOG = new URL('./failed.log', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')

// ---- 1. TMDB 拉片单（上映 90 天+，全球热度；tmdbId 留着供库存过滤用） ----
const RELEASED_BEFORE = new Date(Date.now() - 90 * 86400_000).toISOString().slice(0, 10)
console.log(`[plan] 目标 ${TOTAL} 部${CATALOG_TYPE === 'tv' ? '电视剧' : '电影'}（首播/上映 <= ${RELEASED_BEFORE}，全球热度序），批大小 ${BATCH_SIZE}`)

interface CatalogItem { name: string; tmdbId: number }
const catalog: CatalogItem[] = []
const seen = new Set<string>()
for (let page = 1; catalog.length < TOTAL && page <= 500; page++) {
  const isTv = CATALOG_TYPE === 'tv'
  const json = await tmdb.tmdbGet(isTv ? '/3/discover/tv' : '/3/discover/movie', {
    sort_by: 'popularity.desc',
    language: 'zh-CN',
    include_adult: 'false',
    [isTv ? 'first_air_date.lte' : 'primary_release_date.lte']: RELEASED_BEFORE,
    page: String(page)
  })
  const list: any[] = json?.results ?? []
  if (list.length === 0) break
  for (const m of list) {
    const name = isTv ? m.name : m.title
    if (!name || seen.has(name)) continue
    seen.add(name)
    catalog.push({ name, tmdbId: Number(m.id) || 0 })
    if (catalog.length >= TOTAL) break
  }
  console.log(`[tmdb] page=${page} 累计 ${catalog.length} 部`)
  await new Promise(r => setTimeout(r, 300))
}
console.log(`[tmdb] 片单就绪 ${catalog.length} 部`)
if (catalog.length === 0) {
  console.error('[abort] TMDB 片单为空')
  process.exit(1)
}

// ---- 2. 冷却过滤（复用管线口径：10 天内搜过的片名跳过，天然支持断点续跑） ----
const cooled = await keywordRepo.findRecentUsed(10)
const afterCooldown = catalog.filter(c => !cooled.has(c.name))
console.log(`[cooldown] 冷却跳过 ${catalog.length - afterCooldown.length} 部，余 ${afterCooldown.length} 部`)

// ---- 2.5 库存过滤（2026-09-14 用户拍板）：片单先查 share 表，库里已有该作品的不再搜索 ----
// 命中任一即算库存存在：a) title 归一化（去空白+小写，与 KeywordRepository 同口径）精确等于片单名
//                      b) tmdbMeta.tmdbId 等于片单 TMDB id——仅认 source=tmdb/缺省 且 mediaType 对齐的行，
//                         否则 anilist/bangumi/game 的外部 id 与 TMDB id 空间会撞号
const pendingShare = await (async () => {
  const { default: db } = await import(
    fileUrl('../../backend/apps/crossPlatformBackend/src/config/db.ts')
  )
  const existedNames = new Set<string>()
  const existedIds = new Set<string>()
  const mediaType = CATALOG_TYPE === 'tv' ? 'tv' : 'movie'
  const CHUNK = 400
  for (let i = 0; i < afterCooldown.length; i += CHUNK) {
    const chunk = afterCooldown.slice(i, i + CHUNK)
    const names = chunk.map(c => normalizeTitle(c.name))
    const ids = chunk.filter(c => c.tmdbId > 0).map(c => String(c.tmdbId))
    const [rows] = (await (db as any).query(
      `SELECT title, tmdbMeta->>'$.tmdbId' AS metaId
         FROM share
        WHERE deletedAt IS NULL
          AND (LOWER(REPLACE(title, ' ', '')) IN (:names)
               OR (tmdbMeta IS NOT NULL
                   AND (tmdbMeta->>'$.source' IS NULL OR tmdbMeta->>'$.source' IN ('', 'tmdb'))
                   AND (tmdbMeta->>'$.mediaType' = :mediaType OR tmdbMeta->>'$.mediaType' IS NULL)
                   AND tmdbMeta->>'$.tmdbId' IN (:ids)))`,
      { replacements: { names, ids: ids.length ? ids : ['__none__'], mediaType } }
    )) as [any[], any?]
    for (const r of rows) {
      if (r?.title) existedNames.add(normalizeTitle(String(r.title)))
      if (r?.metaId) existedIds.add(String(r.metaId))
    }
  }
  return afterCooldown.filter(c => !existedNames.has(normalizeTitle(c.name)) && !existedIds.has(String(c.tmdbId)))
})()
console.log(`[inventory] share 库存跳过 ${afterCooldown.length - pendingShare.length} 部，待爬 ${pendingShare.length} 部\n`)
const pending = pendingShare

// ---- 3. 分批逐片执行（每批一个真实任务行） ----
let totalImported = 0
let totalDuplicate = 0
let totalFailed = 0
let emptyBatches = 0
const startedAt = Date.now()
const failedLines: string[] = []

for (let b = 0; b < pending.length; b += BATCH_SIZE) {
  const batch = pending.slice(b, b + BATCH_SIZE)
  const batchNo = Math.floor(b / BATCH_SIZE) + 1
  console.log(`\n========== 批次 ${batchNo}（${batch.length} 部：${batch[0].name} ... ${batch[batch.length - 1].name}） ==========`)

  // 3.1 建真实任务行（后台任务列表页可见本批现场）
  const task = await panCrawlService.createTask('system', { mode: 'manual', keywords: batch.map(c => c.name), searchSuffix: '网盘', remark: `TMDB 批量收录 批次${batchNo}` })
  const taskId = String((task as any).id ?? (task as any).task?.id)
  let imported = 0, duplicated = 0, failed = 0, processed = 0

  for (const [i, item] of batch.entries()) {
    const title = item.name
    const query = `${title} 网盘`
    try {
      // 3.2 生产同款搜索（UAPI + 页面探索线 + 提链，内部含关键词记录/统计）
      const { keyword: kwRecord } = await keywordRepo.findOrCreate(title, 'auto', `tmdb_ingest_${taskId}`)
      await keywordRepo.updateLastUsed(kwRecord.id, taskId)

      const { links } = await panCrawlService.searchPanLinks(title, '网盘', MAX_LINKS_PER_MOVIE)
      // 3.3 生产同款入库（验活 → fileTree/tmdbMeta 直写 → urlHash 去重）
      let created = 0
      for (const link of links) {
        const r = await panCrawlService.persistResource(taskId, title, query, link, undefined)
        if (r.created) created++
        else duplicated++
      }
      imported += created
      duplicated += (links.length - created)
      if (links.length === 0) {
        // 无链接不算失败（未上映/小众片正常），仅记一行备查
        console.log(`  [${i + b + 1}] ${title}: 无网盘链接`)
      } else {
        console.log(`  [${i + b + 1}] ${title}: 提取 ${links.length} 条，入库 ${created}，重复 ${links.length - created}`)
      }
      await keywordRepo.updateStats(kwRecord.id, { searchCount: 1, successCount: 1, linkCount: links.length, importCount: created })
    } catch (e: any) {
      failed++
      const msg = String(e?.message || e).slice(0, 200)
      const line = `${new Date().toISOString()} | ${title} | ${msg}`
      failedLines.push(line)
      console.log(`  [${i + b + 1}] ❌ ${title}: ${msg}`)
      fs.appendFileSync(FAILED_LOG, line + '\n')
      try {
        const { keyword: kwRecord } = await keywordRepo.findOrCreate(title, 'auto', `tmdb_ingest_${taskId}`)
        await keywordRepo.updateStats(kwRecord.id, { searchCount: 1, successCount: 0, linkCount: 0, importCount: 0 })
      } catch { /* 统计失败不影响主流程 */ }
    }
    processed++
    // 3.4 任务行统计推进（后台列表实时可见）
    await taskRepo.update(taskId, {
      processedKeywords: processed,
      successCount: processed - failed,
      failCount: failed,
      panLinkCount: imported + duplicated,
      extractedCount: imported + duplicated,
      importedCount: imported,
      duplicateCount: duplicated
    }).catch(() => {})
    if (i < batch.length - 1) await new Promise(r => setTimeout(r, MOVIE_INTERVAL_MS))
  }

  // 3.5 批次收口：任务行置终态
  await taskRepo.update(taskId, { status: 'success', processedKeywords: processed, successCount: processed - failed, failCount: failed, importedCount: imported, duplicateCount: duplicated })
  totalImported += imported
  totalDuplicate += duplicated
  totalFailed += failed
  console.log(`[batch ${batchNo}] 完成：入库 ${imported} / 重复 ${duplicated} / 失败 ${failed}（累计导入 ${totalImported}，耗时 ${Math.round((Date.now() - startedAt) / 60000)} 分钟）`)

  if (imported === 0) {
    emptyBatches++
    console.log(`[warn] 本批零导入（连续 ${emptyBatches}/${EMPTY_BATCH_ABORT}）`)
    if (emptyBatches >= EMPTY_BATCH_ABORT) {
      console.error(`[abort] 连续 ${EMPTY_BATCH_ABORT} 批零导入，熔断`)
      break
    }
  } else {
    emptyBatches = 0
  }
}

console.log(`\n========== 方案 B（逐个执行）完成 ==========`)
console.log(`片单 ${pending.length} 部，导入 ${totalImported} / 重复 ${totalDuplicate} / 失败 ${totalFailed}，耗时 ${Math.round((Date.now() - startedAt) / 60000)} 分钟`)
console.log(failedLines.length ? `失败清单已写 ${FAILED_LOG}（${failedLines.length} 条），回头 grep 片名即可复盘` : '全程无失败')
process.exit(0)
