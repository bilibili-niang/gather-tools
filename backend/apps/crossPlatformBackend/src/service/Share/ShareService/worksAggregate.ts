/**
 * ShareService 职责D：全量聚合 + 快照引擎（2026-10-27 自 index.ts 平移拆分，纯移动不改逻辑）
 *
 * worksSnapshotRepo / worksSnapshotSavedAt 由实例字段降为模块级变量——单例下模块单次加载，
 * 进程内单份状态，语义等价。shareRepo 由 facade（index.ts）参数传入（仅 buildWorksAggregate
 * 的 findWorkShareRowsThin 消费）。pickWorkMeta 复用 ./workCards。
 */

import { createGzip, gunzip } from 'node:zlib'
import { promisify } from 'node:util'
import { Readable, Writable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { Op } from 'sequelize'
import ShareItem from '@/schema/share/ShareItem'
import ShareWork from '@/schema/share/ShareWork'
import CronConfigRepository from '@/repository/CronConfigRepository'
import type ShareRepository from '@/repository/ShareRepository'
import { shareItemService } from '@/service/Share/ItemService'
import { worksCacheState, type WorksAggregateRow } from '@/service/Share/shared/worksCache'
import { info as logInfo, warn as logWarn } from '@/config/log4j'
import { pickWorkMeta } from './workCards'

/** 首页影片聚合缓存 TTL（listItems SWR，2026-10-04；与 landing 同为分钟级延迟先例） */
const WORKS_CACHE_TTL_MS = 5 * 60 * 1000
/** works 聚合快照：落 cron_config KV（gzip+base64），跨重启免冷构建。
 * 契约版本变更换版本号，旧快照自然失效（铁律：不写格式兼容代码） */
const WORKS_SNAPSHOT_KEY = 'share:worksAggregateSnapshot'
// 2026-11-27 bump 2→3：e: 组键纳入 kind（e:tmdb:X → e:tmdb:tv:X），旧快照以旧 workKey 为对象 key，
// version 校验相等会静默误用旧数据，必须强制失效重建。
// 2026-12-10 bump 4→5：作品管理页上线，聚合行新增 workTitle 字段 + share_work.status 过滤（隐藏作品不入卡），
// 旧快照缺字段且含隐藏作品，必须强制失效重建。
const WORKS_SNAPSHOT_VERSION = 5
/** 快照落库节流：只为桥接重启窗口，不值得每次 5 分钟重算都全量写库 */
const WORKS_SNAPSHOT_MIN_INTERVAL_MS = 30 * 60 * 1000
/** 快照成员行投影白名单：拼卡/代表比较器只消费这些字段。全列版（findWorkShareRowsThin
 * 含 url(2000)/aiReviewResult JSON）实测 65.4MB JSON / 21.3MB base64——超 MEDIUMTEXT，
 * 且 1.9G 主机启动时 parse 65MB JSON 有 OOM 风险。改消费面须同步改此清单并 bump 版本号 */
const WORKS_SNAPSHOT_MEMBER_FIELDS = ['id', 'platform', 'extractCode', 'linkStatus', 'viewCount', 'fileCountPath', 'totalSizePath', 'source'] as const

/** gunzip 异步版走 libuv 线程池，避免在 API 主线程同步解压数十 MB */
const gunzipAsync = promisify(gunzip)

/** 首页条目卡字段投影（0923-item-normalize 规范化后直分页条目表；仓储纪律显式 attributes 不 SELECT *）。
 * genres 仅 genre 内存筛选路径需要，由调用方另行追加
 */
const ITEM_CARD_ATTRIBUTES: string[] = [
  'id', 'workId', 'groupKey', 'title', 'kind', 'seasonNumber', 'externalSource', 'externalId',
  'year', 'posterPath', 'voteAverage', 'createdAt'
]

/** 快照仓储（原 ShareService 实例字段 worksSnapshotRepo；降为模块级单份，语义等价） */
const worksSnapshotRepo = new CronConfigRepository()
/** 快照节流水位（进程内；0=本进程尚未落过，首次必落） */
let worksSnapshotSavedAt = 0

/**
 * 启动前只预载快照，不触发重算。让首个列表请求不再在请求线程里同步
 * gunzip + JSON.parse 约 49MB 聚合 JSON；快照缺失时直接返回，不阻塞启动。
 */
export async function warmWorksSnapshot(): Promise<boolean> {
  if (worksCacheState.cache || worksCacheState.building) return false
  const snapshot = await loadWorksSnapshot()
  if (!snapshot) return false
  // 用当前时间而非 builtAt：给重启后 5 分钟 TTL 缓冲，避免刚起来就全量重算+压缩抢 CPU
  worksCacheState.cache = { works: snapshot.works, at: Date.now(), refreshing: null }
  logInfo(`[ShareService] 启动预载聚合快照（${snapshot.works.length} 部影片，构建于 ${new Date(snapshot.builtAt).toISOString()}，5 分钟内不重算）`)
  return true
}

/**
 * 首页影片聚合缓存读取（SWR：TTL 内直返；过期触发后台重算并先返旧值；
 * 冷启动先试跨重启快照（载入即按 builtAt 视为过期，走同一过期分支「先返旧值+后台重算」），
 * 无快照则共享同一构建 Promise）
 */
export async function getWorksAggregate(shareRepo: ShareRepository): Promise<WorksAggregateRow[]> {
  if (!worksCacheState.cache && !worksCacheState.building) {
    const snapshot = await loadWorksSnapshot()
    if (snapshot) {
      // 同上：载入即续 5 分钟 TTL，避免冷启动第一波请求就撞上全量重算
      worksCacheState.cache = { works: snapshot.works, at: Date.now(), refreshing: null }
      logInfo(`[ShareService] listItems 载入聚合快照（${snapshot.works.length} 部影片，构建于 ${new Date(snapshot.builtAt).toISOString()}），5 分钟后重算`)
    }
  }
  const cached = worksCacheState.cache
  if (cached) {
    if (Date.now() - cached.at >= WORKS_CACHE_TTL_MS && !cached.refreshing) {
      cached.refreshing = buildWorksAggregate(shareRepo)
        .then((works) => {
          worksCacheState.cache = { works, at: Date.now(), refreshing: null }
          logInfo('[ShareService] listItems 影片聚合缓存已刷新')
        })
        .catch((e) => {
          worksCacheState.cache!.refreshing = null
          logWarn(`[ShareService] listItems 影片聚合后台重算失败（沿用旧值）: ${(e as Error).message}`)
        })
    }
    return cached.works
  }
  // 冷启动：并发请求共享同一次构建（building 去重）
  if (!worksCacheState.building) {
    const t0 = Date.now()
    worksCacheState.building = buildWorksAggregate(shareRepo)
      .then((works) => {
        worksCacheState.cache = { works, at: Date.now(), refreshing: null }
        logInfo(`[ShareService] listItems 影片聚合冷构建完成 ${Date.now() - t0}ms（${works.length} 部影片）`)
        worksCacheState.building = null
        return works
      })
      .catch((e) => {
        worksCacheState.building = null
        throw e
      })
  }
  return worksCacheState.building
}

/**
 * 重聚合（SWR 缓存的构建路径，低频执行）：条目全扫（瘦列）→ workKey 去季分组 →
 * 代表条目挑选（质量优先）→ 热度汇总（边批查 + 资源 viewCount 批查）→
 * 成员资源行并轨（边批查 + findWorkShareRows 批查，含 fileCount/totalSize 的 fileTree
 * JSON_EXTRACT——每 TTL 只付一次，热路径零 DB）
 */
async function buildWorksAggregate(shareRepo: ShareRepository): Promise<WorksAggregateRow[]> {
  // 2026-11-19 闸门配置：条目隐藏口径跟随 requireOnline——下架门槛放开时隐藏条目（status=1）
  // 也参与聚合（对应下架资源的条目化内容重新可见）；hasTree/sourceTypes 闸门在成员行查询
  // （findWorkShareRowsThin → buildPublicScopeWhereSync）内已按配置放行
  const { getShareSearchGates } = await import('@/service/Share/shared/searchGates')
  const gates = await getShareSearchGates()
  const items = (await ShareItem.findAll({
    where: gates.requireOnline ? { status: 0 } : {},
    attributes: [...ITEM_CARD_ATTRIBUTES, 'originalTitle', 'genres', 'originCountries'],
    raw: true
  })) as any[]

  // 作品可见性 + 作品级标题（2026-12-10 作品管理页）：后台 status=1 隐藏的作品不入 C 端聚合，
  // 与详情页 verifyWorkId（where status:0）同口径；作品表标题随聚合带出，供卡片优先展示。
  // 一次 IN 批查（3~4 万作品按 ids 分批由 ORM 处理），不逐条查库。
  const workIds = [...new Set(items.map((it) => String(it.workId || '')).filter(Boolean))]
  const worksById = new Map<string, { id: string; title: string }>()
  for (let i = 0; i < workIds.length; i += 1000) {
    const batch = workIds.slice(i, i + 1000)
    const rows = (await ShareWork.findAll({
      where: { id: { [Op.in]: batch }, status: 0 },
      attributes: ['id', 'title'],
      raw: true
    })) as Array<{ id: string; title: string }>
    for (const row of rows) worksById.set(String(row.id), row)
  }

  // 作品分组（2026-12-10）：按不可变的 workId 分组，替代旧的 workKey 派生键。
  // 回填后每个条目都有 workId；同源多季条目共享同一 workId，天然聚到一部作品。
  const workMap = new Map<string, any[]>()
  for (const it of items) {
    const wid = String(it.workId || '')
    if (!wid || !worksById.has(wid)) continue
    const arr = workMap.get(wid) ?? []
    arr.push(it)
    workMap.set(wid, arr)
  }

  const allItemIds = items.map((it) => String(it.id))
  // 边只批查一次：既做成员归属，也做热度聚合（viewCount 直接取自成员资源行，省一趟资源批查）。
  // 隐藏边（status=1，对应垃圾条目/隐藏条目）随 requireOnline 闸门一起放行——保持「条目隐藏」
  // 与「资源下架」同一开关语义，避免下架门槛放开后条目卡仍被隐藏边扣住
  const allEdges = ((await shareItemService.listEdgesByItemIds(allItemIds)) as any[]).filter(
    (e) => gates.requireOnline || Number(e.status) === 0
  )
  const shareIds = [...new Set(allEdges.map((e) => String(e.shareId)))]
  // 聚合构建专用瘦列变体：8k 行剔除 fileTree/tmdbMeta 大 JSON 传输（全量版实测冷构建 247s）
  const memberShareRows = shareIds.length
    ? ((await shareRepo.findWorkShareRowsThin(shareIds)) as Array<Record<string, any>>)
    : []
  const shareById = new Map(memberShareRows.map((r) => [String(r.id), r]))

  // 热度：条目 = 其全部公开边资源 viewCount 之和（与原 getHotByItem 口径一致）
  const hotByItem = new Map<string, number>()
  for (const e of allEdges) {
    const view = Number(shareById.get(String(e.shareId))?.viewCount)
    if (!Number.isFinite(view)) continue
    hotByItem.set(String(e.itemId), (hotByItem.get(String(e.itemId)) ?? 0) + view)
  }

  // 成员归属：边 → 条目 → workId；按 shareId 去重
  const workIdByItem = new Map<string, string>()
  for (const [wid, members] of workMap) for (const it of members) workIdByItem.set(String(it.id), wid)
  const membersByWork = new Map<string, Array<Record<string, any>>>()
  for (const e of allEdges) {
    const wid = workIdByItem.get(String(e.itemId))
    const share = shareById.get(String(e.shareId))
    if (!wid || !share) continue
    const arr = membersByWork.get(wid) ?? []
    if (!arr.some((m) => String(m.id) === String(share.id))) arr.push(share)
    membersByWork.set(wid, arr)
  }

  const works: WorksAggregateRow[] = []
  for (const [workId, memberItems] of workMap) {
    const rep = pickWorkMeta(memberItems)
    if (!rep) continue
    const hot = memberItems.reduce((sum, it) => sum + (hotByItem.get(String(it.id)) ?? 0), 0)
    const latestCreatedAt = memberItems.reduce(
      (acc, it) => (new Date(it.createdAt).getTime() > new Date(acc ?? 0).getTime() ? it.createdAt : acc),
      memberItems[0]?.createdAt ?? null
    )
    works.push({
      workId,
      // workKey 兼容字段：取代表条目的去季键（当前形态），仅供内部排序参考，不再是身份
      workKey: String(rep.groupKey || '').replace(/:[^:]*$/, ''),
      // 作品表标题（后台编辑优先展示；空值回退代表条目标题）
      workTitle: worksById.get(workId)?.title ?? null,
      items: memberItems, rep, hot, latestCreatedAt, members: membersByWork.get(workId) ?? []
    })
  }
  // 无成员不成卡（资源全部下架/软删的影片），构建期剔除使 total 精确
  const result = works.filter((w) => w.members.length > 0)
  void saveWorksSnapshot(result).catch((e) => {
    logWarn(`[ShareService] listItems 聚合快照落库失败（不影响缓存）: ${(e as Error).message}`)
  })
  return result
}

/** 读聚合快照（形状 = WorksAggregateRow，members 为 7 字段投影；JSON 往返后日期为 ISO 字符串——
 * 消费点全部 new Date() 包裹或直通响应序列化，行为等价）。
 * null/版本不符/结构无效一律返回 null 走正常冷构建（契约整体无效走主路径，不补默认值） */
async function loadWorksSnapshot(): Promise<{ works: WorksAggregateRow[]; builtAt: number } | null> {
  try {
    const raw = await worksSnapshotRepo.getJson<{ version: number; builtAt: number; payload: string } | null>(WORKS_SNAPSHOT_KEY, null)
    if (!raw || raw.version !== WORKS_SNAPSHOT_VERSION || !Number.isFinite(raw.builtAt)) return null
    const buf = await gunzipAsync(Buffer.from(raw.payload, 'base64'))
    const works = JSON.parse(buf.toString('utf8')) as WorksAggregateRow[]
    if (!Array.isArray(works)) return null
    return { works, builtAt: raw.builtAt }
  } catch {
    return null
  }
}

/** 聚合快照落 cron_config（成员行按白名单投影 → gzip+base64；超限由 DB 报错走 warn，不做预判分支） */
async function saveWorksSnapshot(works: WorksAggregateRow[]): Promise<void> {
  if (Date.now() - worksSnapshotSavedAt < WORKS_SNAPSHOT_MIN_INTERVAL_MS) return
  worksSnapshotSavedAt = Date.now()
  const lean = works.map((w) => ({
    ...w,
    members: w.members.map((m) => Object.fromEntries(WORKS_SNAPSHOT_MEMBER_FIELDS.map((f) => [f, (m as any)[f]])))
  }))
  const t0 = Date.now()
  // 分片 stringify + 流式 gzip：每 200 部让出一次事件循环，避免一次 JSON.stringify(49MB)
  // 把主线程钉死约 700ms；gzip 走 zlib 流（libuv 线程池），不再同步压缩
  let jsonBytes = 0
  async function* snapshotJsonStream(): AsyncGenerator<string> {
    yield '['
    for (let i = 0; i < lean.length; i++) {
      const piece = (i ? ',' : '') + JSON.stringify(lean[i])
      jsonBytes += Buffer.byteLength(piece)
      yield piece
      if (i % 200 === 199) await new Promise<void>((resolve) => setImmediate(resolve))
    }
    yield ']'
  }
  const gzChunks: Buffer[] = []
  const sink = new Writable({
    write(chunk: Buffer, _enc, cb) {
      gzChunks.push(chunk)
      cb()
    }
  })
  // level=1：快照只服务重启桥接，解压后仍是完整 JSON；用压缩率换 CPU，避免 2 核机器上压缩抢满核
  await pipeline(Readable.from(snapshotJsonStream(), { objectMode: false }), createGzip({ level: 1 }), sink)
  const payload = Buffer.concat(gzChunks).toString('base64')
  const tZip = Date.now()
  // 内容不变不重写：单值 5.5MB，每 30 分钟无条件重写曾致 cron_config 17 行膨胀到 11MB、
  // 日均 250MB+ binlog churn（2026-10-12 实测）。快照只服务重启桥接，数据没变时旧值照常可用。
  // 直接比对 base64，禁止再 loadWorksSnapshot()——那会多解压+parse 49MB，纯浪费主线程
  const raw = await worksSnapshotRepo.getJson<{ payload?: string } | null>(WORKS_SNAPSHOT_KEY, null)
  const tRead = Date.now()
  if (raw?.payload === payload) {
    logInfo(`[ShareService] listItems 聚合快照未变化，跳过写库（JSON ${(jsonBytes / 1024 / 1024).toFixed(1)}MB / base64 ${(payload.length / 1024 / 1024).toFixed(2)}MB，序列化+压缩 ${tZip - t0}ms / 读库 ${tRead - tZip}ms）`)
    return
  }
  await worksSnapshotRepo.setJson(WORKS_SNAPSHOT_KEY, { version: WORKS_SNAPSHOT_VERSION, builtAt: Date.now(), payload })
  logInfo(`[ShareService] listItems 聚合快照已落库（base64 ${(payload.length / 1024 / 1024).toFixed(2)}MB，${works.length} 部影片，序列化+压缩 ${tZip - t0}ms / 写库 ${Date.now() - tRead}ms）`)
}
