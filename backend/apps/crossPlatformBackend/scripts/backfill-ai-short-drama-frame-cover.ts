/**
 * 一次性存量回填：AI 短剧 not_found → 网盘视频截帧海报。
 *
 * 复用 FrameCoverService.generateFrameCover（与入库自动截帧、后台批量截帧同一链路）：
 *   夸克视频头 Range 0-2MB → ffmpeg 截帧 → sharp 压缩 → R2 → 写 share_item/share.tmdbMeta.posterPath。
 *
 * 口径：未软删 + metaMatchStatus=not_found + 标题含 AI短剧 + 文件树有带 fid 的视频节点。
 * 单条失败不中断；串行 500ms；可干跑。
 *
 * 用法（生产容器内，应用目录）：
 *   npx dotenv -e .env.production -- npx tsx scripts/backfill-ai-short-drama-frame-cover.ts
 *   npx dotenv -e .env.production -- npx tsx scripts/backfill-ai-short-drama-frame-cover.ts --apply
 *   ... --limit 1 --ids id1,id2
 */
import { Op } from 'sequelize'
import { writeFileSync } from 'node:fs'
import '@/config/db'
import Share from '@/schema/share/Share'
import { assertFrameCoverReady, generateFrameCover, pickFirstVideoFid } from '@/service/Share/FrameCoverService'
import { shareFileTreeService } from '@/service/Share/ShareFileTreeService'

const INTERVAL_MS = 500
const REFRESH_INTERVAL_MS = 800

function arg(name: string, fallback = ''): string {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`))
  return hit ? hit.slice(name.length + 3) : fallback
}
function flag(name: string): boolean {
  return process.argv.includes(`--${name}`)
}

async function main(): Promise<void> {
  const apply = flag('apply')
  const refresh = flag('refresh')
  const limit = Number(arg('limit', '0')) || 0
  const ids = arg('ids').split(',').map((s) => s.trim()).filter(Boolean)
  if (process.argv.some((a) => a.startsWith('--ids=')) && ids.length === 0) {
    console.error('[frame-backfill] --ids 为空，拒绝执行（避免误跑全量）')
    process.exit(1)
  }

  await assertFrameCoverReady()

  const where: any = { deletedAt: { [Op.is]: null }, metaMatchStatus: 'not_found' }
  if (ids.length) where.id = { [Op.in]: ids }
  else where[Op.or] = [
    { title: { [Op.like]: '%AI短剧%' } },
    { title: { [Op.like]: '%Ai短剧%' } },
    { title: { [Op.like]: '%ai短剧%' } }
  ]
  const rows = (await Share.findAll({
    where,
    attributes: ['id', 'title', 'platform', 'fileTree'],
    order: [['createdAt', 'ASC']]
  })) as any[]
  const targets = limit > 0 ? rows.slice(0, limit) : rows
  console.log(`[frame-backfill] candidates=${rows.length} run=${targets.length} apply=${apply} refresh=${refresh}`)

  const report: any[] = []
  let generated = 0
  let skipped = 0
  let failed = 0
  let noFid = 0

  for (let i = 0; i < targets.length; i += 1) {
    let row = targets[i]
    const tag = `[${i + 1}/${targets.length}] ${String(row.id).slice(0, 8)} ${String(row.title).slice(0, 32)}`

    // 存量老资源的 fid 可能已与分享内容不一致：先重爬文件树，再按新 fid 截帧
    if (refresh) {
      try {
        const [target] = await shareFileTreeService.listRefreshTargets({ ids: [row.id] })
        if (target) {
          const { item, outcome } = await shareFileTreeService.refreshOne(target)
          console.log(`${tag} → 刷新文件树 ${outcome} fileCount=${item.fileCount ?? '-'} ${item.reason || ''}`)
          if (i < targets.length - 1) await new Promise((r) => setTimeout(r, REFRESH_INTERVAL_MS))
        } else {
          console.log(`${tag} → 刷新文件树 skip(无目标)`)
        }
        const fresh = await Share.findOne({ where: { id: row.id }, attributes: ['id', 'title', 'platform', 'fileTree'], raw: true }) as any
        if (fresh) row = fresh
      } catch (e: any) {
        console.log(`${tag} → 刷新文件树失败 ${String(e?.message || e).slice(0, 120)}（继续用旧树）`)
      }
    }

    const fid = pickFirstVideoFid(row.fileTree)
    if (!fid) {
      console.log(`${tag} → skip(无视频fid)`)
      noFid += 1
      report.push({ id: row.id, title: row.title, outcome: 'no_fid' })
      continue
    }
    try {
      if (!apply) {
        console.log(`${tag} → 可截帧 fid=${fid.slice(0, 8)}`)
        generated += 1
        report.push({ id: row.id, title: row.title, outcome: 'ready', fid })
      } else {
        const result = await generateFrameCover(row.id, fid)
        if (result.ok) {
          console.log(`${tag} → 成功 sec=${result.frameSec} url=${result.url}`)
          generated += 1
          report.push({ id: row.id, title: row.title, outcome: 'generated', ...result })
        } else {
          console.log(`${tag} → 跳过 ${result.reason}`)
          skipped += 1
          report.push({ id: row.id, title: row.title, outcome: 'skipped', reason: result.reason })
        }
      }
    } catch (e: any) {
      console.log(`${tag} → 失败 ${String(e?.message || e).slice(0, 160)}`)
      failed += 1
      report.push({ id: row.id, title: row.title, outcome: 'failed', error: String(e?.message || e) })
    }
    if (i < targets.length - 1) await new Promise((r) => setTimeout(r, INTERVAL_MS))
  }

  const summary = { total: targets.length, generated, skipped, failed, noFid, apply, refresh }
  console.log(`[frame-backfill] summary ${JSON.stringify(summary)}`)
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const path = `/tmp/ai-short-drama-frame-cover-${stamp}${apply ? '-apply' : '-dry'}.json`
  writeFileSync(path, JSON.stringify({ summary, report }, null, 2))
  console.log(`[frame-backfill] report=${path}`)
}

main().catch((e) => {
  console.error('[frame-backfill] fatal', e)
  process.exit(1)
})
