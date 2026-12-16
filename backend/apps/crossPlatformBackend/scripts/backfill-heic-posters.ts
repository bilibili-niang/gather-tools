/**
 * 一次性存量回填：把 fqnovel/红果的 HEIC 海报转成浏览器可解码的 JPEG。
 *
 * 背景：红果 cover_url 大量是 `*.heic`（当前库 259 条 share_item）。Chrome/Edge 不支持
 * HEIC 解码，详情页海报与版本卡会统一走「海报加载失败」兜底；URL 再新也没用。
 *
 * 链路：远端 HEIC → 下载到 /tmp → ImageMagick 转 600×900 JPEG（cover 裁切）
 *   → R2 `affordable-drama/<itemId>/<itemId>-0s.jpg`（符合 poster-proxy 正则）
 *   → 更新 share_item.posterPath、关联 share.tmdbMeta.posterPath、同 URL 的 share_film.posterPath。
 *
 * 用法（生产容器内，应用目录）：
 *   npx dotenv -e .env.production -- npx tsx scripts/backfill-heic-posters.ts
 *   ... --apply
 *   ... --limit=20        只跑前 20 条
 */
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, writeFileSync } from 'node:fs'
import { readFile, unlink } from 'node:fs/promises'
import { promisify } from 'node:util'
import { Op, Sequelize } from 'sequelize'
import '@/config/db'
import Share from '@/schema/share/Share'
import ShareItem from '@/schema/share/ShareItem'
import ShareItemMap from '@/schema/share/ShareItemMap'
import ShareFilm from '@/schema/share/ShareFilm'
import ShareRepository from '@/repository/ShareRepository'
import { coverObjectExists, coverPublicUrl, isR2Configured, putCoverObject } from '@/service/Share/FrameCoverService/r2Client'
import { invalidateWorksCache } from '@/service/Share/shared/worksCache'

const execFileAsync = promisify(execFile)
const CONCURRENCY = 2

function md5(s: string): string {
  return createHash('md5').update(s).digest('hex')
}

/** 与 hongguoCover.ts 的 key 规范保持一致：去签名 query 后取两段 md5，签名变化不会产生新对象。 */
function posterKey(url: string): string {
  const q = url.indexOf('?')
  const clean = q > 0 ? url.slice(0, q) : url
  return `affordable-drama/${md5(clean)}/${md5(`hg:${clean}`)}-0s.jpg`
}

function flag(name: string): boolean {
  return process.argv.includes(`--${name}`)
}

function argValue(name: string): string | null {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`))
  return hit ? hit.slice(name.length + 3) : null
}

async function download(url: string): Promise<Buffer> {
  const res = await fetch(url, {
    headers: {
      'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36',
      referer: 'https://fanqienovel.com/',
      accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8'
    },
    signal: AbortSignal.timeout(25000)
  })
  if (!res.ok) throw new Error(`下载失败 HTTP ${res.status}`)
  const buf = Buffer.from(await res.arrayBuffer())
  if (buf.length < 1000) throw new Error(`下载内容过小 ${buf.length}B`)
  return buf
}

async function toJpeg(input: Buffer, id: string): Promise<Buffer> {
  const heicPath = `/tmp/heic-${id}.heic`
  const jpgPath = `/tmp/heic-${id}.jpg`
  await writeFileSync(heicPath, input)
  try {
    await execFileAsync('/usr/bin/convert', [
      `${heicPath}[0]`,
      '-auto-orient',
      '-resize',
      '640x640>',
      '-strip',
      '-quality',
      '80',
      jpgPath
    ], { timeout: 30000 })
    const out = await readFile(jpgPath)
    if (out.length < 1000) throw new Error(`转换结果过小 ${out.length}B`)
    return out
  } finally {
    await unlink(heicPath).catch(() => {})
    await unlink(jpgPath).catch(() => {})
  }
}

interface ReportRow {
  itemId: string
  title: string
  outcome: 'written' | 'dry' | 'failed' | 'skipped'
  kind?: 'item' | 'film' | 'share'
  oldUrl?: string
  newUrl?: string
  shares?: number
  films?: number
  error?: string
}

/** 单张 HEIC URL → R2 JPEG URL；对象已存在则直接复用。 */
async function convertHeicUrl(oldUrl: string): Promise<string> {
  const key = posterKey(oldUrl)
  if (!(await coverObjectExists(key))) {
    const heic = await download(oldUrl)
    const jpg = await toJpeg(heic, md5(oldUrl).slice(0, 16))
    await putCoverObject(key, jpg)
  }
  return coverPublicUrl(key)
}

async function processOne(item: any, apply: boolean, shareRepo: ShareRepository): Promise<ReportRow> {
  const oldUrl = String(item.posterPath ?? '')
  if (!oldUrl || !/\.heic(?:[?#]|$)/i.test(oldUrl)) {
    return { itemId: item.id, title: item.title, outcome: 'skipped', oldUrl, kind: 'item' }
  }
  try {
    const key = posterKey(oldUrl)
    const newUrl = coverPublicUrl(key)
    if (!apply) return { itemId: item.id, title: item.title, outcome: 'dry', oldUrl, newUrl, kind: 'item' }
    await convertHeicUrl(oldUrl)

    const edges = await ShareItemMap.findAll({ where: { itemId: item.id }, attributes: ['shareId'], raw: true }) as any[]
    const shareIds = [...new Set(edges.map((e) => String(e.shareId)))]
    let shares = 0
    for (const shareId of shareIds) {
      const share = await shareRepo.findOneWhere({ id: shareId })
      if (!share) continue
      const meta = share.tmdbMeta && typeof share.tmdbMeta === 'object' ? share.tmdbMeta as Record<string, any> : null
      // 只改仍指向这张 HEIC 的作品主海报，避免覆盖已人工修正过的海报
      if (meta?.posterPath !== oldUrl) continue
      await shareRepo.updateWhere({ tmdbMeta: { ...meta, posterPath: newUrl } }, { id: shareId })
      shares += 1
    }

    const [filmCount] = await ShareFilm.update(
      { posterPath: newUrl } as any,
      { where: { posterPath: oldUrl } }
    )

    const extra = (item.extraMeta && typeof item.extraMeta === 'object' ? item.extraMeta : {}) as Record<string, unknown>
    await ShareItem.update({
      posterPath: newUrl,
      extraMeta: {
        ...extra,
        coverSource: 'heic-converted',
        coverKey: key,
        coverOriginalUrl: oldUrl,
        coverConvertedAt: new Date().toISOString()
      }
    } as any, { where: { id: item.id } })

    return {
      itemId: item.id,
      title: item.title,
      outcome: 'written',
      kind: 'item',
      oldUrl,
      newUrl,
      shares,
      films: Number(filmCount || 0)
    }
  } catch (e: any) {
    return {
      itemId: item.id,
      title: item.title,
      outcome: 'failed',
      kind: 'item',
      oldUrl,
      error: String(e?.message || e).slice(0, 180)
    }
  }
}

/** 影片卡单独挂的红果 HEIC 封面（不在 share_item 表里）。 */
async function processFilm(film: any, apply: boolean): Promise<ReportRow> {
  const oldUrl = String(film.posterPath ?? '')
  if (!oldUrl || !/\.heic(?:[?#]|$)/i.test(oldUrl)) {
    return { itemId: film.id, title: film.title, outcome: 'skipped', kind: 'film', oldUrl }
  }
  try {
    const newUrl = apply ? await convertHeicUrl(oldUrl) : coverPublicUrl(posterKey(oldUrl))
    if (apply) await ShareFilm.update({ posterPath: newUrl } as any, { where: { id: film.id } })
    return { itemId: film.id, title: film.title, outcome: apply ? 'written' : 'dry', kind: 'film', oldUrl, newUrl }
  } catch (e: any) {
    return { itemId: film.id, title: film.title, outcome: 'failed', kind: 'film', oldUrl, error: String(e?.message || e).slice(0, 180) }
  }
}

/** 作品主档 tmdbMeta.posterPath 里残留的 HEIC（老富化数据）。 */
async function processShareMeta(share: any, apply: boolean, shareRepo: ShareRepository): Promise<ReportRow> {
  let meta = share.tmdbMeta
  if (typeof meta === 'string') {
    try { meta = JSON.parse(meta) } catch { meta = null }
  }
  const oldUrl = String(meta?.posterPath ?? '')
  if (!oldUrl || !/\.heic(?:[?#]|$)/i.test(oldUrl)) {
    return { itemId: share.id, title: share.title, outcome: 'skipped', kind: 'share', oldUrl }
  }
  try {
    const newUrl = apply ? await convertHeicUrl(oldUrl) : coverPublicUrl(posterKey(oldUrl))
    if (apply) await shareRepo.updateWhere({ tmdbMeta: { ...meta, posterPath: newUrl } as any }, { id: share.id })
    return { itemId: share.id, title: share.title, outcome: apply ? 'written' : 'dry', kind: 'share', oldUrl, newUrl }
  } catch (e: any) {
    return { itemId: share.id, title: share.title, outcome: 'failed', kind: 'share', oldUrl, error: String(e?.message || e).slice(0, 180) }
  }
}

async function main(): Promise<void> {
  const apply = flag('apply')
  if (!isR2Configured()) throw new Error('R2 凭据未配置')
  if (!existsSync('/usr/bin/convert')) throw new Error('ImageMagick 未安装，无法转换 HEIC')
  const limit = Number(argValue('limit') || 0)

  const where = { posterPath: { [Op.like]: '%.heic%' } }
  const rows = await ShareItem.findAll({
    where: where as any,
    attributes: ['id', 'title', 'posterPath', 'extraMeta'],
    order: [['updatedAt', 'DESC']],
    limit: limit || undefined,
    raw: true
  }) as any[]

  console.log(`[heic-poster] total=${rows.length} apply=${apply} concurrency=${CONCURRENCY}`)
  const shareRepo = new ShareRepository()
  const report: ReportRow[] = []
  let cursor = 0
  let done = 0

  async function worker(): Promise<void> {
    while (cursor < rows.length) {
      const idx = cursor
      cursor += 1
      const item = rows[idx]
      const tag = `[${idx + 1}/${rows.length}] ${item.id.slice(0, 8)} ${String(item.title).slice(0, 28)}`
      const row = await processOne(item, apply, shareRepo)
      done += 1
      if (row.outcome === 'written') {
        console.log(`${tag} → OK ${row.newUrl} (shares=${row.shares ?? 0}, films=${row.films ?? 0})`)
      } else if (row.outcome === 'failed') {
        console.log(`${tag} → FAIL ${row.error}`)
      } else {
        console.log(`${tag} → ${row.outcome}`)
      }
      report.push(row)
      if (done % 10 === 0) console.log(`[heic-poster] progress ${done}/${rows.length}`)
    }
  }

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, rows.length) }, () => worker()))

  // share_item 之外还有两类 HEIC 残留：影片卡 share_film、作品主档 tmdbMeta.posterPath。
  const films = await ShareFilm.findAll({
    where: { posterPath: { [Op.like]: '%.heic%' } } as any,
    attributes: ['id', 'title', 'posterPath'],
    raw: true
  }) as any[]
  const shares = await Share.findAll({
    where: Sequelize.literal("JSON_UNQUOTE(JSON_EXTRACT(tmdbMeta, '$.posterPath')) LIKE '%.heic%'") as any,
    attributes: ['id', 'title', 'tmdbMeta'],
    raw: true
  }) as any[]
  console.log(`[heic-poster] film=${films.length} shareMeta=${shares.length}`)

  for (let i = 0; i < films.length; i += 1) {
    const row = await processFilm(films[i], apply)
    console.log(`[film ${i + 1}/${films.length}] ${row.outcome} ${row.title}`)
    report.push(row)
  }
  for (let i = 0; i < shares.length; i += 1) {
    const row = await processShareMeta(shares[i], apply, shareRepo)
    console.log(`[shareMeta ${i + 1}/${shares.length}] ${row.outcome} ${row.title}`)
    report.push(row)
  }

  const written = report.filter((r) => r.outcome === 'written').length
  const failed = report.filter((r) => r.outcome === 'failed').length
  const skipped = report.filter((r) => r.outcome === 'skipped').length
  const dry = report.filter((r) => r.outcome === 'dry').length
  if (apply && written > 0) invalidateWorksCache()

  const summary = { total: rows.length, written, failed, skipped, dry, apply }
  console.log(`[heic-poster] summary ${JSON.stringify(summary)}`)
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const out = `/tmp/heic-poster-${stamp}${apply ? '-apply' : '-dry'}.json`
  writeFileSync(out, JSON.stringify({ summary, report }, null, 2))
  console.log(`[heic-poster] report=${out}`)
}

main().then(() => process.exit(0)).catch((e) => {
  console.error('[heic-poster] fatal', e)
  process.exit(1)
})
