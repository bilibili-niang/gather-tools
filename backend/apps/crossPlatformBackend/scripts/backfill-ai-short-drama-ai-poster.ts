/**
 * 一次性存量回填：AI 短剧 not_found → AI 概念海报（占位）。
 *
 * 背景：36 条 AI 短剧的夸克分享已全部失效（status=3），截帧链路拿不到视频帧；
 * 用户确认改用 AI 生成占位海报，先让首页卡片有图，等之后补到可用资源再换真实截帧。
 *
 * 链路：本地生成并压缩的 jpg（/tmp/ai-posters/<shareId>.jpg）
 *   → R2 `affordable-drama/<shareId>/ai-poster.jpg`
 *   → 写 share_item.posterPath + extraMeta.coverSource='ai-placeholder'
 *   → 写 share.tmdbMeta.posterPath（保留 notFound 语义，不动 metaMatchStatus）。
 *
 * 用法（生产容器内，应用目录）：
 *   npx dotenv -e .env.production -- npx tsx scripts/backfill-ai-short-drama-ai-poster.ts
 *   ... --apply
 */
import { readFileSync, existsSync, writeFileSync } from 'node:fs'
import '@/config/db'
import Share from '@/schema/share/Share'
import ShareItem from '@/schema/share/ShareItem'
import ShareItemMap from '@/schema/share/ShareItemMap'
import ShareRepository from '@/repository/ShareRepository'
import { coverPublicUrl, isR2Configured, putCoverObject } from '@/service/Share/FrameCoverService/r2Client'
import { invalidateWorksCache } from '@/service/Share/shared/worksCache'

const POSTER_DIR = '/tmp/ai-posters'

function flag(name: string): boolean {
  return process.argv.includes(`--${name}`)
}

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T
}

interface Row { id: string; title: string }

async function main(): Promise<void> {
  const apply = flag('apply')
  if (!isR2Configured()) throw new Error('R2 凭据未配置')
  const rows = readJson<Row[]>(`${POSTER_DIR}/manifest.json`)
  console.log(`[ai-poster] total=${rows.length} apply=${apply}`)

  const shareRepo = new ShareRepository()
  const report: any[] = []
  let written = 0
  let skipped = 0
  let failed = 0

  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i]
    const tag = `[${i + 1}/${rows.length}] ${row.id.slice(0, 8)} ${row.title.slice(0, 30)}`
    const path = `${POSTER_DIR}/${row.id}.jpg`
    if (!existsSync(path)) {
      console.log(`${tag} → skip(无图片)`)
      skipped += 1
      report.push({ id: row.id, title: row.title, outcome: 'no_file' })
      continue
    }
    try {
      const edges = await ShareItemMap.findAll({ where: { shareId: row.id }, attributes: ['itemId'], raw: true }) as any[]
      const itemIds = [...new Set(edges.map((e) => String(e.itemId)))]
      if (itemIds.length !== 1) {
        console.log(`${tag} → skip(条目数=${itemIds.length})`)
        skipped += 1
        report.push({ id: row.id, title: row.title, outcome: 'skip_edges', itemCount: itemIds.length })
        continue
      }
      const jpg = readFileSync(path)
      // 必须符合 Worker poster-proxy 的路径正则：affordable-drama/<32hex>/<32hex>-<N>s.jpg
      const key = `affordable-drama/${row.id}/${row.id}-0s.jpg`
      const url = coverPublicUrl(key)
      if (apply) {
        await putCoverObject(key, jpg)
        const item = await ShareItem.findOne({ where: { id: itemIds[0] }, attributes: ['id', 'extraMeta'], raw: true }) as any
        const extra = (item?.extraMeta && typeof item.extraMeta === 'object' ? item.extraMeta : {}) as Record<string, unknown>
        await ShareItem.update({
          posterPath: url,
          extraMeta: {
            ...extra,
            coverSource: 'ai-placeholder',
            coverKey: key,
            coverGeneratedAt: new Date().toISOString(),
            coverNote: '原网盘分享已失效，AI 概念海报占位'
          }
        }, { where: { id: itemIds[0] } })

        const share = await shareRepo.findOneWhere({ id: row.id })
        if (share) {
          const meta = (share.tmdbMeta && typeof share.tmdbMeta === 'object' ? { ...share.tmdbMeta } : {
            tmdbId: 0, mediaType: 'tv' as const, title: row.title, originalTitle: null,
            releaseDate: null, year: null, backdropPath: null, overview: '', voteAverage: null,
            genres: [], notFound: true, retrievedAt: new Date().toISOString()
          }) as Record<string, any>
          await shareRepo.updateWhere({
            tmdbMeta: { ...meta, posterPath: url, posterAiPlaceholder: true }
          }, { id: row.id })
        }
        console.log(`${tag} → 写入 ${url}`)
      } else {
        console.log(`${tag} → 可写 ${url}`)
      }
      written += 1
      report.push({ id: row.id, title: row.title, outcome: 'written', key, url })
    } catch (e: any) {
      console.log(`${tag} → 失败 ${String(e?.message || e).slice(0, 160)}`)
      failed += 1
      report.push({ id: row.id, title: row.title, outcome: 'failed', error: String(e?.message || e) })
    }
    await new Promise((r) => setTimeout(r, 120))
  }

  if (apply && written > 0) invalidateWorksCache()
  const summary = { total: rows.length, written, skipped, failed, apply }
  console.log(`[ai-poster] summary ${JSON.stringify(summary)}`)
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const out = `/tmp/ai-poster-${stamp}${apply ? '-apply' : '-dry'}.json`
  writeFileSync(out, JSON.stringify({ summary, report }, null, 2))
  console.log(`[ai-poster] report=${out}`)
}

main().catch((e) => {
  console.error('[ai-poster] fatal', e)
  process.exit(1)
})
