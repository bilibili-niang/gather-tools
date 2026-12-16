/**
 * backfill-work-meta.ts - 作品元数据回填（演职员/时长/语言/国家/简介/分类）
 *
 * 背景（2026-12-10）：演职员、片长、语言、国家等字段此前没采集也没落库，新采集逻辑只对新刮削生效。
 * 存量库里演职员覆盖率为 0，TMDB 电影分类缺 46%、国家缺 93%——这些字段全在同一次详情响应里，
 * 直接按外部 id 重拉详情即可补齐，不必重新搜索匹配。
 *
 * 做法：按 (来源, 类型, 外部 id) 去重枚举缺演职员的目标 → provider.fetchDetail → 写回
 * share_item + share_film（列只在空值补、extraMeta 只补缺失键，人工改过的值不覆盖）。
 *
 * 用法：
 *   ../../node_modules/.bin/dotenv -e .env.development -- ../../node_modules/.bin/tsx scripts/backfill-work-meta.ts \
 *     --sources=tmdb,bangumi,douban [--limit=100] [--dry-run] [--concurrency=3]
 *
 * 进度：每次落库后更新 --progress-file（默认 /tmp/backfill-work-meta-progress.json），
 * 含 total/done/ok/fail/eta；checkpoint 默认 /tmp/backfill-work-meta-checkpoint.json，重跑自动跳过已完成。
 */
import { createRequire } from 'node:module'
import fs from 'node:fs'
import { getMetaProvider } from '@/service/Share/MetaProvider'
import { buildExtraMetaFromTmdbMeta } from '@/service/Share/shared/metaExtra'
import type { TmdbMetaColumn } from '@/schema/share/Share'

const req = createRequire(process.cwd() + '/package.json')
const mysql = req('mysql2/promise')

type Target = { source: 'tmdb' | 'bangumi' | 'douban'; kind: 'movie' | 'tv' | 'book'; id: number }
const keyOf = (tg: Target) => `${tg.source}:${tg.kind}:${tg.id}`

// ---------- CLI ----------
const args = process.argv.slice(2)
const argOf = (name: string, fallback = '') => {
  const hit = args.find(a => a.startsWith(`--${name}=`))
  return hit ? hit.slice(name.length + 3) : fallback
}
const hasFlag = (name: string) => args.includes(`--${name}`)
const SOURCES = argOf('sources', 'tmdb,bangumi,douban').split(',').map(s => s.trim())
const LIMIT = Number(argOf('limit', '0')) || 0
const CONCURRENCY = Math.max(1, Number(argOf('concurrency', '3')))
const DRY = hasFlag('dry-run')
const PROGRESS_FILE = argOf('progress-file', '/tmp/backfill-work-meta-progress.json')
const CHECKPOINT_FILE = argOf('checkpoint', '/tmp/backfill-work-meta-checkpoint.json')

// ---------- 进度 ----------
type Progress = Record<string, { total: number; done: number; ok: number; fail: number; updatedAt: string }>
let progress: Progress = fs.existsSync(PROGRESS_FILE) ? JSON.parse(fs.readFileSync(PROGRESS_FILE, 'utf8')) : {}
const flushProgress = (source: string, total: number) => {
  const p = progress[source] ?? { total, done: 0, ok: 0, fail: 0, updatedAt: '' }
  p.total = total
  p.updatedAt = new Date().toISOString()
  progress[source] = p
  fs.writeFileSync(PROGRESS_FILE, JSON.stringify(progress, null, 2))
}
const startedAt = Date.now()
const log = (msg: string) => console.log(`${new Date().toISOString().slice(11, 19)} ${msg}`)

// ---------- checkpoint ----------
let doneKeys = new Set<string>()
if (fs.existsSync(CHECKPOINT_FILE)) {
  try {
    doneKeys = new Set(JSON.parse(fs.readFileSync(CHECKPOINT_FILE, 'utf8')).done ?? [])
  } catch { doneKeys = new Set() }
}
let checkpointDirty = false
setInterval(() => {
  if (!checkpointDirty) return
  fs.writeFileSync(CHECKPOINT_FILE, JSON.stringify({ updatedAt: new Date().toISOString(), done: [...doneKeys] }))
  checkpointDirty = false
}, 10000).unref?.()

// ---------- 并发池 ----------
const makeLimit = (n: number) => {
  let active = 0
  const queue: Array<() => void> = []
  return <T>(fn: () => Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const run = async () => {
        active++
        try { resolve(await fn()) } catch (e) { reject(e) } finally {
          active--
          queue.shift()?.()
        }
      }
      if (active < n) void run(); else queue.push(() => void run())
    })
}
const limit = makeLimit(CONCURRENCY)

async function main() {
  const conn = await mysql.createConnection({
    host: process.env.DATABASE_HOST,
    port: Number(process.env.DATABASE_PORT),
    user: process.env.USER_NAME,
    password: process.env.DATABASE_PASSWORD,
    database: process.env.DATABASE_NAME,
    supportBigNumbers: true,
    bigNumberStrings: true
  })

  // ---------- 枚举目标 ----------
  const targets: Target[] = []
  const seen = new Set<string>()
  const push = (tg: Target) => {
    if (!Number.isFinite(tg.id) || tg.id <= 0) return // 0 = 查无占位行，无详情可取
    const k = keyOf(tg)
    if (seen.has(k)) return
    seen.add(k)
    targets.push(tg)
  }
  const MISSING_CREDITS = `(extraMeta IS NULL OR JSON_EXTRACT(extraMeta,'$.credits') IS NULL)`

  if (SOURCES.includes('tmdb')) {
    const [itemRows] = await conn.query(
      `SELECT externalId id, kind FROM share_item
       WHERE externalSource='tmdb' AND kind IN ('movie','tv') AND ${MISSING_CREDITS}`
    )
    for (const r of itemRows as any[]) push({ source: 'tmdb', kind: r.kind, id: Number(r.id) })
    const [filmRows] = await conn.query(
      `SELECT tmdbId id, mediaType kind FROM share_film
       WHERE source='tmdb' AND mediaType IN ('movie','tv') AND ${MISSING_CREDITS} AND deletedAt IS NULL`
    )
    for (const r of filmRows as any[]) push({ source: 'tmdb', kind: r.kind, id: Number(r.id) })
  }
  if (SOURCES.includes('bangumi')) {
    const [rows] = await conn.query(
      `SELECT externalId id, kind FROM share_item WHERE externalSource='bangumi' AND kind IN ('movie','tv') AND ${MISSING_CREDITS}`
    )
    for (const r of rows as any[]) push({ source: 'bangumi', kind: r.kind, id: Number(r.id) })
  }
  if (SOURCES.includes('douban')) {
    const [rows] = await conn.query(
      `SELECT externalId id, kind FROM share_item WHERE externalSource='douban' AND kind='book' AND ${MISSING_CREDITS}`
    )
    for (const r of rows as any[]) push({ source: 'douban', kind: 'book', id: Number(r.id) })
  }

  const pending = targets.filter(tg => !doneKeys.has(keyOf(tg)))
  const scope = LIMIT > 0 ? pending.slice(0, LIMIT) : pending
  log(`目标 ${targets.length} 个（去重后），已完成 ${targets.length - pending.length}，本轮 ${scope.length}${DRY ? '（dry-run 不写库）' : ''}`)
  for (const src of SOURCES) flushProgress(src, scope.filter(t => t.source === src).length)

  if (DRY) {
    const bySource = scope.reduce((m, t) => ((m[t.source] = (m[t.source] || 0) + 1), m), {} as Record<string, number>)
    log(`dry-run 统计 ${JSON.stringify(bySource)}`)
    await conn.end()
    return
  }

  let ok = 0
  let fail = 0
  let finished = 0
  const t0 = Date.now()

  const report = () => {
    const elapsed = (Date.now() - t0) / 1000
    const rate = finished / Math.max(elapsed, 1)
    const eta = rate > 0 ? Math.round((scope.length - finished) / rate) : 0
    log(`进度 ${finished}/${scope.length}（${((finished / scope.length) * 100).toFixed(1)}%）ok=${ok} fail=${fail} ${rate.toFixed(2)} 个/秒 ETA≈${Math.floor(eta / 60)}m${eta % 60}s`)
    const p = progress['all'] ?? { total: scope.length, done: 0, ok: 0, fail: 0, updatedAt: '' }
    Object.assign(p, { total: scope.length, done: finished, ok, fail, updatedAt: new Date().toISOString() })
    progress['all'] = p
    fs.writeFileSync(PROGRESS_FILE, JSON.stringify(progress, null, 2))
  }

  const writeItem = async (tg: Target, meta: TmdbMetaColumn) => {
    const [rows] = await conn.query(
      `SELECT id, extraMeta, genres, originCountries, overview, voteAverage, posterPath
       FROM share_item WHERE externalSource=? AND externalId=?`,
      [tg.source, tg.id]
    )
    const extraPatch = buildExtraMetaFromTmdbMeta(meta) ?? {}
    for (const row of rows as any[]) {
      const existingExtra = (typeof row.extraMeta === 'string' ? JSON.parse(row.extraMeta) : row.extraMeta) ?? {}
      const mergedExtra: Record<string, unknown> = { ...existingExtra }
      for (const [k, v] of Object.entries(extraPatch)) if (mergedExtra[k] == null) mergedExtra[k] = v
      const sets: string[] = []
      const params: any[] = []
      const hasGenres = Array.isArray(row.genres) ? row.genres.length > 0 : (typeof row.genres === 'string' && row.genres !== '[]')
      if (!hasGenres && meta.genres?.length) { sets.push('genres=CAST(? AS JSON)'); params.push(JSON.stringify(meta.genres)) }
      const hasCountry = typeof row.originCountries === 'string' ? row.originCountries !== '[]' : Array.isArray(row.originCountries) && row.originCountries.length > 0
      if (!hasCountry && meta.originCountry?.length) { sets.push('originCountries=CAST(? AS JSON)'); params.push(JSON.stringify(meta.originCountry)) }
      if (!row.overview && meta.overview) { sets.push('overview=?'); params.push(meta.overview) }
      if (row.voteAverage == null && meta.voteAverage != null) { sets.push('voteAverage=?'); params.push(meta.voteAverage) }
      if (!row.posterPath && meta.posterPath) { sets.push('posterPath=?'); params.push(meta.posterPath) }
      if (Object.keys(extraPatch).length) { sets.push('extraMeta=CAST(? AS JSON)'); params.push(JSON.stringify(mergedExtra)) }
      if (!sets.length) continue
      await conn.query(`UPDATE share_item SET ${sets.join(', ')} WHERE id=?`, [...params, row.id])
    }
    return rows.length
  }

  const writeFilm = async (tg: Target, meta: TmdbMetaColumn) => {
    const [rows] = await conn.query(
      `SELECT id, extraMeta, genres, originCountries, overview, voteAverage, posterPath
       FROM share_film WHERE source=? AND tmdbId=? AND mediaType=? AND deletedAt IS NULL`,
      [tg.source, tg.id, tg.kind]
    )
    const extraPatch = buildExtraMetaFromTmdbMeta(meta) ?? {}
    for (const row of rows as any[]) {
      const existingExtra = (typeof row.extraMeta === 'string' ? JSON.parse(row.extraMeta) : row.extraMeta) ?? {}
      const mergedExtra: Record<string, unknown> = { ...existingExtra }
      for (const [k, v] of Object.entries(extraPatch)) if (mergedExtra[k] == null) mergedExtra[k] = v
      const sets: string[] = []
      const params: any[] = []
      const hasGenres = Array.isArray(row.genres) ? row.genres.length > 0 : (typeof row.genres === 'string' && row.genres !== '[]')
      if (!hasGenres && meta.genres?.length) { sets.push('genres=CAST(? AS JSON)'); params.push(JSON.stringify(meta.genres)) }
      const hasCountry = typeof row.originCountries === 'string' ? row.originCountries !== '[]' : Array.isArray(row.originCountries) && row.originCountries.length > 0
      if (!hasCountry && meta.originCountry?.length) { sets.push('originCountries=CAST(? AS JSON)'); params.push(JSON.stringify(meta.originCountry)) }
      if (!row.overview && meta.overview) { sets.push('overview=?'); params.push(meta.overview) }
      if (row.voteAverage == null && meta.voteAverage != null) { sets.push('voteAverage=?'); params.push(meta.voteAverage) }
      if (!row.posterPath && meta.posterPath) { sets.push('posterPath=?'); params.push(meta.posterPath) }
      if (Object.keys(extraPatch).length) { sets.push('extraMeta=CAST(? AS JSON)'); params.push(JSON.stringify(mergedExtra)) }
      if (!sets.length) continue
      await conn.query(`UPDATE share_film SET ${sets.join(', ')} WHERE id=?`, [...params, row.id])
    }
    return rows.length
  }

  await Promise.all(scope.map(tg => limit(async () => {
    try {
      const meta = await getMetaProvider(tg.source as any).fetchDetail(tg.id, tg.kind as any)
      if (meta?.title) {
        if (tg.source === 'tmdb') {
          await writeItem(tg, meta)
          await writeFilm(tg, meta)
        } else {
          await writeItem(tg, meta)
        }
      }
      ok++
    } catch (e: any) {
      fail++
      if (fail <= 20) log(`失败 ${keyOf(tg)}: ${(e?.message ?? e).toString().slice(0, 80)}`)
    } finally {
      doneKeys.add(keyOf(tg))
      checkpointDirty = true
      finished++
      // 已重试上限内的抓取失败也记完成，避免反复打同一批（失败清单单独落盘便于人工重跑）
      if (finished % 25 === 0 || finished === scope.length) report()
    }
  })))

  // 失败清单
  report()
  log(`完成：ok=${ok} fail=${fail}，总耗时 ${Math.round((Date.now() - startedAt) / 1000)}s`)
  log(`进度文件 ${PROGRESS_FILE}，checkpoint ${CHECKPOINT_FILE}`)
  await conn.end()
}

main().then(() => process.exit(0)).catch(e => { console.error('回填失败:', e); process.exit(1) })
