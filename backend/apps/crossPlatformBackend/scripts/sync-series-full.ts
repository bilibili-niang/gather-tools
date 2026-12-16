/**
 * 系列归组全量补齐脚本：循环调 filmService.syncSeriesFromCollections 直到无新进展。
 * 背景：远程库 share_series 长期为 0（归组只随富化增量触发），用户要求一次性补齐，
 * 使 C 端系列详情页（蜘蛛侠系列 → 蜘蛛侠1/2/3）有数据。
 *
 * 运行：
 *   本地：cd backend/apps/crossPlatformBackend && npx cross-env NODE_ENV=development dotenv -e .env.development -- npx tsx scripts/sync-series-full.mts
 *   容器：docker exec admin-prod npx tsx --tsconfig tsconfig.json scripts/sync-series-full.mts
 *
 * 依赖 TMDB 网络（逐影片拉 belongs_to_collection），每批 50 部限流友好；
 * 终止条件：一批内 grouped/noCollection/failed 全 0（扫描完毕）或达到最大轮数保险。
 */
import { filmService } from '@/service/Share/FilmService'
import seq from '@/config/db'

const MAX_ROUNDS = 200
const SLEEP_MS = 800

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function main() {
  await seq.authenticate()
  const totals = { scanned: 0, grouped: 0, seriesCreated: 0, noCollection: 0, failed: 0 }

  for (let round = 1; round <= MAX_ROUNDS; round++) {
    const r = await filmService.syncSeriesFromCollections(50)
    totals.scanned += r.scanned
    totals.grouped += r.grouped
    totals.seriesCreated += r.seriesCreated
    totals.noCollection += r.noCollection
    totals.failed += r.failed
    console.log(`[round ${round}]`, JSON.stringify(r), `| 累计:`, JSON.stringify(totals))
    // 无可扫描行 / 本批全部无合集（已扫完未归组集合）→ 结束
    if (r.scanned === 0 || (r.grouped === 0 && r.noCollection === 0 && r.failed === 0)) break
    await sleep(SLEEP_MS)
  }

  const [[series]] = (await seq.query('SELECT COUNT(*) AS n FROM share_series')) as any[]
  const [[filmLeft]] = (await seq.query('SELECT COUNT(*) AS n FROM share_film WHERE seriesId IS NULL AND tmdbId > 0 AND seasonNumber = 0')) as any[]
  console.log('=== 完成 ===')
  console.log('累计:', JSON.stringify(totals))
  console.log('share_series 总数:', series.n, '| 未归组整部影片剩余:', filmLeft.n)
  await seq.close()
}

main().catch((e) => {
  console.error('FAILED:', e.message)
  process.exit(1)
})
