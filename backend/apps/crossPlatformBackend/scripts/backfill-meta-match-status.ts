/**
 * 存量回填：刮削状态口径修复（2026-12-09）
 *
 * 背景：旧口径只按 share.tmdbMeta.notFound 派生状态，导致「条目层已匹配到图书/影视、
 * 主绑定仍是 notFound 占位」的资源长期显示为查无（同一行两个互斥断言）。
 * 新口径见 schema/share/matchStatus：条目证据优先，matched 时用条目元数据回写主绑定。
 *
 * 本脚本做两件事，均可重复执行（幂等）：
 *   A. 证据纠正：metaMatchStatus='not_found' 但名下存在 e: 已匹配条目 → 重算状态并回写主绑定；
 *   B. 类型纠正：仍为查无、但形态确定为书籍的占位（mediaType='movie'）→ 改回 mediaType='book'，
 *      清掉冒充的 source='tmdb'（否则后续按影视源顺序拿书名去搜电影库）。
 *
 * 默认 dry-run 只统计不改库；加 --apply 才写。分页按 id 游标推进，避免大表全量加载。
 *
 * 运行（在 backend/apps/crossPlatformBackend 下）：
 *   dry-run：pnpm tsx scripts/backfill-meta-match-status.ts
 *   落库：   pnpm tsx scripts/backfill-meta-match-status.ts --apply
 *   限量：   pnpm tsx scripts/backfill-meta-match-status.ts --apply --max 500
 */
import { addAliases } from 'module-alias'
import path from 'path'

addAliases({ '@': path.join(__dirname, '../src') })

import { Op } from 'sequelize'
import db from '@/config/db'
import Share from '@/schema/share/Share'
import ShareItem from '@/schema/share/ShareItem'
import ShareItemMap from '@/schema/share/ShareItemMap'
import { shareItemService } from '@/service/Share/ItemService'

const APPLY = process.argv.includes('--apply')
const MAX = Number((process.argv.find(a => a.startsWith('--max')) ?? '').split(/[ =]/)[1] || 0) || Infinity
const PAGE = 200
const BOOK_EXTS = new Set(['pdf', 'epub', 'mobi', 'azw3', 'azw', 'djvu', 'doc', 'docx'])
const VIDEO_EXTS = new Set(['mp4', 'mkv', 'avi', 'ts', 'rmvb', 'wmv', 'mov', 'flv', 'webm', 'm4v'])

interface Stat {
  scanned: number
  evidenceFixed: number
  kindFixed: number
  skippedManual: number
  failed: number
}

/** 树是否文档主导（与 MetaEnrichService.classifyTree 同阈值：文档占比 ≥0.6） */
function isBookTree(tree: any): boolean {
  if (!tree) return false
  let book = 0
  let video = 0
  let other = 0
  const walk = (n: any, visited: { n: number }) => {
    if (!n || visited.n >= 400) return
    visited.n += 1
    if (n.type === 'file') {
      const dot = String(n.name || '').lastIndexOf('.')
      const ext = dot >= 0 ? String(n.name).slice(dot + 1).toLowerCase() : ''
      if (BOOK_EXTS.has(ext)) book += 1
      else if (VIDEO_EXTS.has(ext)) video += 1
      else other += 1
      return
    }
    for (const c of n.children ?? []) walk(c, visited)
  }
  walk(tree, { n: 0 })
  const total = book + video + other
  return total > 0 && book / total >= 0.6
}

/** 资源形态是否书籍：审查结论 kind 优先，其次文件树扩展名占比 */
function looksLikeBook(share: any): boolean {
  const kind = String(share.aiReviewResult?.kind ?? share.get?.('aiReviewResult')?.kind ?? '')
  if (kind === 'book') return true
  const tree = share.fileTree?.tree ?? share.get?.('fileTree')?.tree ?? null
  return isBookTree(tree)
}

/**
 * 按页批量取「e: 已匹配条目」：1 次 share_item_map + 1 次 share_item 替掉每行 2 次。
 * 生产库是跨公网连（<SERVER-IP>:23303），逐行查会把 1 万行放大成 2 万次往返，
 * 实测 11 分钟扫不完一页一页推进；批量后每页固定 2 次往返。
 */
async function loadMatchedItemsBatch(shareIds: string[]): Promise<Map<string, any[]>> {
  const out = new Map<string, any[]>()
  if (!shareIds.length) return out
  const edges = (await ShareItemMap.findAll({
    where: { shareId: shareIds },
    attributes: ['shareId', 'itemId'],
    raw: true
  })) as any[]
  if (!edges.length) return out
  const byItem = new Map<string, any>()
  const itemIds = Array.from(new Set(edges.map(e => String(e.itemId)).filter(Boolean)))
  if (itemIds.length) {
    const items = (await ShareItem.findAll({
      where: { id: itemIds, matchStatus: { [Op.in]: ['matched', 'verified'] }, externalSource: { [Op.ne]: 'none' } },
      raw: true
    })) as any[]
    for (const i of items) byItem.set(String(i.id), i)
  }
  for (const e of edges) {
    const hit = byItem.get(String(e.itemId))
    if (!hit) continue
    const sid = String(e.shareId)
    const cur = out.get(sid)
    if (cur) cur.push(hit)
    else out.set(sid, [hit])
  }
  return out
}

async function run(): Promise<void> {
  const stat: Stat = { scanned: 0, evidenceFixed: 0, kindFixed: 0, skippedManual: 0, failed: 0 }
  let cursor = ''
  const samples: string[] = []

  while (stat.scanned < MAX) {
    const rows = (await Share.findAll({
      where: { deletedAt: null, metaMatchStatus: 'not_found', ...(cursor ? { id: { [Op.gt]: cursor } } : {}) },
      attributes: ['id', 'title', 'tmdbMeta', 'manualMatch', 'fileTree', 'aiReviewResult'],
      order: [['id', 'ASC']],
      limit: PAGE
    })) as any[]
    if (!rows.length) break

    const evidence = await loadMatchedItemsBatch(rows.map(r => String(r.id)))
    console.log(`  进度 ${stat.scanned + rows.length} 行，本页有证据 ${evidence.size} 条`)

    for (const row of rows) {
      if (stat.scanned >= MAX) break
      stat.scanned += 1
      cursor = String(row.id)
      try {
        const meta = row.tmdbMeta ?? null
        const items = evidence.get(String(row.id)) ?? []

        // A. 条目证据优先：已有 e: 命中条目 → 状态重算（matched + 主绑定回写，人工断言不覆盖）
        if (items.length) {
          if (row.manualMatch) {
            stat.skippedManual += 1
          } else {
            if (APPLY) {
              const status = await shareItemService.recomputeShareMetaStatus(String(row.id))
              if (status !== 'matched') throw new Error(`重算结果非 matched(${status})`)
            }
            stat.evidenceFixed += 1
            if (samples.length < 8) samples.push(`证据纠正 ${String(row.id).slice(0, 8)}「${String(row.title).slice(0, 30)}」items=${items.length} first=${items[0].externalSource}`)
            continue
          }
        }

        // B. 形态纠正：查无但确认是书 → mediaType 从 movie 改 book，清掉冒充的 tmdb 来源
        if (meta?.notFound && meta.mediaType !== 'book' && looksLikeBook(row)) {
          if (APPLY) {
            await Share.update(
              { tmdbMeta: { ...meta, mediaType: 'book', source: undefined } },
              { where: { id: row.id } }
            )
          }
          stat.kindFixed += 1
          if (samples.length < 8) samples.push(`类型纠正 ${String(row.id).slice(0, 8)}「${String(row.title).slice(0, 30)}」movie→book`)
        }
      } catch (e) {
        stat.failed += 1
        console.log(`  ! ${String(row.id).slice(0, 8)} 处理失败：${(e as Error).message}`)
      }
    }
  }

  console.log(`\n[backfill-meta-match-status] ${APPLY ? '已落库' : 'dry-run（未写库）'}`)
  console.log(`  扫描查无资源 ${stat.scanned} 条`)
  console.log(`  证据纠正（查无→matched） ${stat.evidenceFixed} 条`)
  console.log(`  类型纠正（movie→book）小计 ${stat.kindFixed} 条`)
  console.log(`  人工断言跳过 ${stat.skippedManual} 条 / 异常 ${stat.failed} 条`)
  for (const s of samples) console.log(`  样例：${s}`)
  if (!APPLY) console.log('\n加 --apply 才会真正写库。')
}

run()
  .catch(e => {
    console.error('[backfill-meta-match-status] 执行失败：', e)
    process.exitCode = 1
  })
  .finally(() => {
    void db.close()
  })
