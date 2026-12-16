/**
 * 短剧封面截帧富化编排服务（2026-12-12）
 *
 * 场景：夸克网盘 + 刮削 not_found + 无海报的短剧，用视频画面截帧补首页封面。
 * 链路（PoC 全链路已验证，见 .docs/12-12/短剧封面截帧富化方案.md）：
 *   1) openPlayStream(shareId, fid, Range 0-2MB) 拉视频头（复用 QuarkPlayService 的
 *      cookie+UA+referer + 403 自动重签，不自己碰 cookie）
 *   2) grabCoverFromHead 截一张正片帧 → sharp 压缩（frameGrabber）
 *   3) putCoverObject 上传 R2（r2Client，SigV4 端到端已实测 PUT 200）
 *   4) 写回：share_item.posterPath（首页卡片直接数据源）+ extraMeta 溯源；
 *      share.tmdbMeta.posterPath（主绑定保持一致）；metaMatchStatus 保持 not_found
 *   5) 失效首页聚合缓存，使新封面可见
 *
 * 幂等：key=affordable-drama/<shareId>/<fid>-<sec>s.jpg，生成前 coverObjectExists 跳过。
 * 写回纪律：以 MySQL 为准，R2 对象与库字段同步（方案 §3.4 一致性原则）。
 */
import ShareItem from '@/schema/share/ShareItem'
import ShareItemMap from '@/schema/share/ShareItemMap'
import ShareRepository from '@/repository/ShareRepository'
import { openPlayStream } from '@/service/Share/QuarkPlayService'
import { invalidateWorksCache } from '@/service/Share/shared/worksCache'
import { info as logInfo, warn as logWarn } from '@/config/log4j'
import {
  coverObjectKey,
  coverObjectExists,
  coverPublicUrl,
  deleteCoverObject,
  isR2Configured,
  putCoverObject
} from './r2Client'
import { grabCoverFromHead, isFfmpegAvailable, VIDEO_HEAD_BYTES } from './frameGrabber'

/** 封面溯源写入 share_item.extraMeta 的键 */
const COVER_TRACE_KEY = 'coverSource'

/** 在文件树中找第一个带 fid 的视频节点（深度优先）；批量任务与入库自动触发共用。
 *  视频扩展名与 QuarkPlayService.VIDEO_EXT 对齐。 */
const VIDEO_NODE_RE = /\.(mp4|mkv|avi|ts|m2ts|mov|flv|rmvb|rm|wmv|mpg|mpeg)$/i
export function pickFirstVideoFid(tree: any): string | null {
  const walk = (node: any): string | null => {
    if (!node || typeof node !== 'object') return null
    if (node.type === 'file' && node.fid && VIDEO_NODE_RE.test(String(node.name || ''))) return String(node.fid)
    for (const child of node.children ?? []) {
      const hit = walk(child)
      if (hit) return hit
    }
    return null
  }
  return walk(tree?.tree ?? tree)
}

export interface FrameCoverResult {
  ok: boolean
  /** 跳过原因（已存在/查无帧/未匹配等） */
  reason?: string
  /** R2 完整展示 URL（成功时） */
  url?: string
  /** R2 对象 key（成功时，便于回滚删除） */
  key?: string
  frameSec?: number
}

/** 前置校验：R2 凭据 + ffmpeg 就绪（批量任务启动前调一次，避免逐条失败） */
export async function assertFrameCoverReady(): Promise<void> {
  if (!isR2Configured()) {
    throw new Error('R2 凭据未配置：需 R2_ACCOUNT_ID / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY')
  }
  if (!(await isFfmpegAvailable())) {
    throw new Error('ffmpeg 不可用：生产容器需 apt-get install ffmpeg（Debian 12）或配置 FFMPEG_BIN')
  }
}

/**
 * 为单个资源+文件节点生成封面。
 * @param shareId 资源 id（必须 QUARK 平台）
 * @param fid 文件树中视频节点 fid
 * @param opts.onlyIfNoPoster true=该作品代表条目已有 posterPath 则跳过（默认）
 */
export async function generateFrameCover(
  shareId: string,
  fid: string,
  opts: { onlyIfNoPoster?: boolean } = {}
): Promise<FrameCoverResult> {
  try {
    const shareRepo = new ShareRepository()
    const share = await shareRepo.findOneWhere({ id: shareId })
    if (!share) return { ok: false, reason: '资源不存在' }
    if (share.platform !== 'QUARK') return { ok: false, reason: '仅夸克资源支持截帧' }

    // 关联条目（经 share_item_map 边表）：封面写到条目表才是首页卡片直接数据源
    const edges = await ShareItemMap.findAll({
      where: { shareId }, attributes: ['itemId'], raw: true
    }) as any[]
    const itemIds = [...new Set(edges.map((e) => String(e.itemId)))]
    // 只对「资源恰好关联 1 个条目」的短路剧补封面：单条目=整资源一部剧（PoC 样本形态），
    // 封面 fid 即该剧画面，写回无歧义。多条目资源（合集/多剧）暂跳过，避免把某剧封面写到另一条目。
    if (itemIds.length !== 1) {
      return { ok: false, reason: `资源关联 ${itemIds.length} 个条目（非单剧），暂不补封面` }
    }
    const itemRows = await ShareItem.findAll({
      where: { id: itemIds }, attributes: ['id', 'posterPath', 'extraMeta'], raw: true
    }) as any[]
    if (!itemRows.length) return { ok: false, reason: '资源无关联条目（无作品身份）' }
    if (opts.onlyIfNoPoster !== false && itemRows.some((it) => it.posterPath)) {
      return { ok: false, reason: '条目已有海报，跳过' }
    }

    // 1) 拉视频头（复用播放链路的 cookie/重签；Range 只需前 2MB）
    const upstream = await openPlayStream(shareId, fid, `bytes=0-${VIDEO_HEAD_BYTES - 1}`)
    if (!upstream.ok && upstream.status !== 206) {
      return { ok: false, reason: `拉流失败 HTTP ${upstream.status}` }
    }
    const headBuffer = Buffer.from(await upstream.arrayBuffer())
    if (headBuffer.length < 1024) return { ok: false, reason: '视频头为空' }

    // 2) 截帧 + 压缩
    const grabbed = await grabCoverFromHead(headBuffer)
    if (!grabbed) return { ok: false, reason: '候选时间点均为黑屏/片头，无可用帧' }

    // 3) 上传 R2（key 幂等；先探测存在性避免重复 PUT）
    const key = coverObjectKey(shareId, fid, grabbed.frameSec)
    if (await coverObjectExists(key)) {
      // 对象已在：仅补写库字段（可能上次上传成功但写库失败）
      const url = coverPublicUrl(key)
      await writeBack(shareId, itemRows, url, key, grabbed.frameSec, { r2Exists: true })
      return { ok: true, url, key, frameSec: grabbed.frameSec, reason: 'R2 对象已存在，补写库字段' }
    }
    await putCoverObject(key, grabbed.jpg)

    // 4) 写回库字段
    const url = coverPublicUrl(key)
    await writeBack(shareId, itemRows, url, key, grabbed.frameSec, { r2Exists: false })

    // 5) 失效首页聚合缓存
    invalidateWorksCache()
    logInfo(`[FrameCover] 生成成功 shareId=${shareId} fid=${fid} sec=${grabbed.frameSec} url=${url}`)
    return { ok: true, url, key, frameSec: grabbed.frameSec }
  } catch (e) {
    const msg = (e as Error).message || String(e)
    logWarn(`[FrameCover] 生成失败 shareId=${shareId} fid=${fid}: ${msg.slice(0, 200)}`)
    return { ok: false, reason: msg.slice(0, 200) }
  }
}

/** 写回：share_item.posterPath + extraMeta 溯源；share.tmdbMeta.posterPath。metaMatchStatus 不动。 */
async function writeBack(
  shareId: string,
  itemRows: any[],
  url: string,
  key: string,
  frameSec: number,
  _opts: { r2Exists: boolean }
): Promise<void> {
  const trace = {
    [COVER_TRACE_KEY]: 'frame',
    coverShareId: shareId,
    coverObjectKey: key,
    coverFrameSec: frameSec,
    coverGeneratedAt: new Date().toISOString()
  }
  for (const it of itemRows) {
    const extra = (it.extraMeta && typeof it.extraMeta === 'object' ? it.extraMeta : {}) as Record<string, unknown>
    await ShareItem.update(
      { posterPath: url, extraMeta: { ...extra, ...trace } },
      { where: { id: it.id } }
    )
  }
  const shareRepo = new ShareRepository()
  const share = await shareRepo.findOneWhere({ id: shareId })
  if (share) {
    const meta = share.tmdbMeta ? { ...share.tmdbMeta } : {
      // notFound 占位：只补 posterPath，不改匹配语义
      tmdbId: 0, mediaType: 'tv' as const, title: share.title, originalTitle: null,
      releaseDate: null, year: null, backdropPath: null, overview: '', voteAverage: null,
      genres: [], notFound: true, retrievedAt: new Date().toISOString()
    }
    await shareRepo.updateWhere({ tmdbMeta: { ...meta, posterPath: url } }, { id: shareId })
  }
}

/** 回滚：删除 R2 对象 + 清空库字段 posterPath（溯源 extraMeta 保留以便审计） */
export async function rollbackFrameCover(shareId: string, key: string): Promise<void> {
  await deleteCoverObject(key)
  const edges = await ShareItemMap.findAll({ where: { shareId }, attributes: ['itemId'], raw: true }) as any[]
  const itemIds = [...new Set(edges.map((e) => String(e.itemId)))]
  if (itemIds.length) {
    await ShareItem.update({ posterPath: null }, { where: { id: itemIds } })
  }
  // 清 share.tmdbMeta.posterPath，保留其余元数据字段
  const shareRepo = new ShareRepository()
  const share = await shareRepo.findOneWhere({ id: shareId })
  if (share?.tmdbMeta) {
    await shareRepo.updateWhere({ tmdbMeta: { ...share.tmdbMeta, posterPath: null } }, { id: shareId })
  }
  invalidateWorksCache()
  logInfo(`[FrameCover] 回滚完成 shareId=${shareId} key=${key}`)
}

export { isR2Configured } from './r2Client'
