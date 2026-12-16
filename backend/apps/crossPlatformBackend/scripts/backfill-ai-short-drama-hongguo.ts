/**
 * 一次性存量回填：AI 短剧 not_found → 红果（openhongguo）元数据。
 *
 * 背景：入库自动富化只覆盖新资源（AutoHongguoService），存量 42 条 AI 短剧仍为 not_found，
 * 首页无海报/简介。本脚本复用现有 hongguoProvider + shareItemService，串行、限速、可干跑。
 *
 * 用法（生产容器内，应用目录）：
 *   npx dotenv -e .env.production -- npx tsx scripts/backfill-ai-short-drama-hongguo.ts            # 干跑
 *   npx dotenv -e .env.production -- npx tsx scripts/backfill-ai-short-drama-hongguo.ts --apply    # 写库
 *   ... --limit 5 --ids id1,id2
 *
 * 守卫：清洗后标题相似度 ≥ min-sim(默认 0.6) 才写；manualMatch=true 跳过；不覆盖已有 matched。
 */
import { Op } from 'sequelize'
import { writeFileSync } from 'node:fs'
import '@/config/db'
import ShareRepository from '@/repository/ShareRepository'
import { hongguoProvider } from '@/service/Share/MetaProvider/hongguoProvider'
import { shareItemService } from '@/service/Share/ItemService'
import { filmService } from '@/service/Share/FilmService'
import { cleanDisplayTitle } from '@/service/Share/shared/displayTitle'
import { metaMatchStatusOf, type TmdbMetaColumn } from '@/schema/share/Share'

const AI_RE = /(?:AI|Ai|ai)\s*短剧/i
const COLLECTION_RE = /(?:合集|短剧更新目录|漫剧日报|短剧日报)/
const DEFAULT_MIN_SIM = 0.6
const INTERVAL_MS = 2000

function arg(name: string, fallback = ''): string {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`))
  return hit ? hit.slice(name.length + 3) : fallback
}
function flag(name: string): boolean {
  return process.argv.includes(`--${name}`)
}

/** 与 hongguoProvider 同口径的归一化编辑距离 */
function similarity(a: string, b: string): number {
  const m = a.length
  const n = b.length
  if (!m || !n) return 0
  if (a === b) return 1
  let prev = Array.from({ length: n + 1 }, (_, i) => i)
  let cur = new Array<number>(n + 1)
  for (let i = 1; i <= m; i += 1) {
    cur[0] = i
    for (let j = 1; j <= n; j += 1) {
      cur[j] = Math.min(cur[j - 1] + 1, prev[j] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    ;[prev, cur] = [cur, prev]
  }
  return 1 - prev[n] / Math.max(m, n)
}

async function main(): Promise<void> {
  const apply = flag('apply')
  const limit = Number(arg('limit', '0')) || 0
  const minSim = Number(arg('min-sim', String(DEFAULT_MIN_SIM)))
  const ids = arg('ids').split(',').map((s) => s.trim()).filter(Boolean)
  if (process.argv.some((a) => a.startsWith('--ids=')) && ids.length === 0) {
    console.error('[backfill] --ids 为空，拒绝执行（避免误跑全量）')
    process.exit(1)
  }
  const repo = new ShareRepository()

  const where: any = ids.length ? { id: { [Op.in]: ids } } : { metaMatchStatus: 'not_found' }
  if (!ids.length) where[Op.or] = [
    { title: { [Op.like]: '%AI短剧%' } },
    { title: { [Op.like]: '%Ai短剧%' } },
    { title: { [Op.like]: '%ai短剧%' } }
  ]
  const rows = (await repo.findAll({
    where,
    attributes: ['id', 'title', 'platform', 'tmdbMeta', 'manualMatch', 'metaMatchStatus'],
    order: [['createdAt', 'ASC']]
  })) as any[]
  const targets = limit > 0 ? rows.slice(0, limit) : rows
  console.log(`[backfill] candidates=${rows.length} run=${targets.length} apply=${apply} minSim=${minSim}`)

  const report: any[] = []
  const backup: any[] = []
  let matched = 0
  let rejected = 0
  let notFound = 0
  let failed = 0
  let skipped = 0

  for (let i = 0; i < targets.length; i += 1) {
    const row = targets[i]
    const clean = cleanDisplayTitle(row.title)
    const tag = `[${i + 1}/${targets.length}] ${String(row.id).slice(0, 8)} ${clean}`
    if (row.manualMatch === true || row.manualMatch === 1) {
      console.log(`${tag} → skip(manualMatch)`)
      skipped += 1
      report.push({ id: row.id, title: clean, outcome: 'skipped' })
      continue
    }
    if (!clean || COLLECTION_RE.test(row.title) || !AI_RE.test(row.title)) {
      console.log(`${tag} → skip(collection/invalid)`)
      skipped += 1
      report.push({ id: row.id, title: clean, outcome: 'skipped', reason: 'collection-or-invalid' })
      continue
    }

    try {
      const result = await hongguoProvider.search(clean, 'multi', 1)
      const first = result.results[0]
      if (!first) {
        console.log(`${tag} → 红果查无`)
        notFound += 1
        report.push({ id: row.id, title: clean, outcome: 'not_found' })
        continue
      }
      const sim = similarity(clean, cleanDisplayTitle(first.title))
      if (sim < minSim) {
        console.log(`${tag} → 拒绝 ${first.title} sim=${sim.toFixed(3)}`)
        rejected += 1
        report.push({ id: row.id, title: clean, outcome: 'rejected', candidate: first.title, sim })
        continue
      }
      const meta = await hongguoProvider.fetchDetail(first.externalId, 'tv')
      const status = metaMatchStatusOf(meta)
      if (apply) {
        backup.push({
          id: row.id,
          title: row.title,
          tmdbMeta: row.tmdbMeta,
          metaMatchStatus: row.metaMatchStatus
        })
        await repo.update(row.id, { tmdbMeta: meta as any, metaMatchStatus: status })
        const itemId = await shareItemService.syncShareItems(row.id, meta as TmdbMetaColumn, [])
        if (!itemId) throw new Error('syncShareItems 未生成主条目')
        await filmService.attachShareFilms(row.id, meta as TmdbMetaColumn, [])
        console.log(`${tag} → 写入 ${first.title} sim=${sim.toFixed(3)} item=${itemId.slice(0, 8)}`)
      } else {
        console.log(`${tag} → 可写 ${first.title} sim=${sim.toFixed(3)} poster=${meta.posterPath ? 'Y' : 'N'}`)
      }
      matched += 1
      report.push({ id: row.id, title: clean, outcome: 'matched', candidate: first.title, sim, meta })
    } catch (e: any) {
      console.log(`${tag} → 失败 ${String(e?.message || e).slice(0, 160)}`)
      failed += 1
      report.push({ id: row.id, title: clean, outcome: 'failed', error: String(e?.message || e) })
    }
    if (i < targets.length - 1) await new Promise((r) => setTimeout(r, INTERVAL_MS))
  }

  const summary = { total: targets.length, matched, rejected, notFound, failed, skipped, apply, minSim }
  console.log(`[backfill] summary ${JSON.stringify(summary)}`)
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  writeFileSync(`/tmp/ai-short-drama-backfill-${stamp}${apply ? '-apply' : '-dry'}.json`, JSON.stringify({ summary, report, backup }, null, 2))
  if (apply && backup.length) {
    writeFileSync(`/tmp/ai-short-drama-backfill-backup-${stamp}.json`, JSON.stringify(backup, null, 2))
    console.log(`[backfill] backup=/tmp/ai-short-drama-backfill-backup-${stamp}.json`)
  }
}

main().catch((e) => {
  console.error('[backfill] fatal', e)
  process.exit(1)
})
