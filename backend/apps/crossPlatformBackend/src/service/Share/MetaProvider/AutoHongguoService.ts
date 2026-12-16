/**
 * 入库自动红果富化触发（2026-12-12）
 *
 * 场景：新资源在 enrichForIngest 阶段只查 TMDB/书籍，短剧必然 notFound。
 * 本服务用 openhongguo 免费 SDK 按剧名兜底补元数据（剧名/集数/简介/题材/封面），
 * 补齐后 tmdbMeta 从 notFound → matched，首页卡片有真实海报与简介。
 *
 * 挂载点：CodeReviewRunner.run 末尾 syncShareItems 之后（条目边已最终确定），
 * 与截帧服务并列；红果先入队（真实封面优先），截帧靠 posterPath 幂等自动跳过。
 *
 * 门槛（同步判定，不满足不入队）：
 *   - 影视树（非 book）且入库 tmdbMeta 为 notFound 占位
 *   - 有有效标题（清洗后非空）
 *   - 条目文件树是视频主导（短剧特征；纯文档/游戏不查红果）
 *   - 标题无日文假名（日文番剧走 Bangumi，不误配国产短剧）
 *
 * 防风控：进程内串行队列 + 间隔（SDK 单条 ~1.5s，2s 间隔温和）；异常自吞只记日志，
 * 绝不阻塞审查/入库主流程。合规提示： niedrig 频率仅补新增，不做存量大规模采集。
 */
import { info as logInfo, warn as logWarn } from '@/config/log4j'
import ShareRepository from '@/repository/ShareRepository'
import { shareItemService } from '@/service/Share/ItemService'
import { filmService } from '@/service/Share/FilmService'
import { cleanDisplayTitle } from '@/service/Share/shared/displayTitle'
import { hongguoProvider } from './hongguoProvider'
import type { FileTreeNode, MetaMatchStatus, TmdbMetaColumn } from '@/schema/share/Share'
import { metaMatchStatusOf } from '@/schema/share/Share'

/** 相邻两条间隔（SDK 搜索 ~1.5s + 详情 ~1s，2s 防字节风控） */
const AUTO_INTERVAL_MS = 2000
/** 树判定节点上限（与 MetaEnrich 一致） */
const CLASSIFY_NODE_CAP = 400
const VIDEO_EXTS = new Set(['mp4', 'mkv', 'avi', 'ts', 'rmvb', 'wmv', 'mov', 'flv', 'webm', 'm4v', 'mpg', 'mpeg', 'vob', '3gp', 'm2ts'])
const JAPANESE_RE = /[\u3040-\u30ff]/

interface AutoShareInput {
  id: string
  title: string
  platform: string
  tmdbMeta: { notFound?: boolean } | null
  fileTree: any
}

/** 树是否视频主导（短剧特征） */
function isVideoDominant(node: FileTreeNode | null | undefined): boolean {
  if (!node) return false
  let video = 0
  let other = 0
  let visited = 0
  const walk = (n: FileTreeNode): void => {
    if (visited >= CLASSIFY_NODE_CAP) return
    visited += 1
    if (n.type === 'file') {
      const dot = String(n.name || '').lastIndexOf('.')
      const ext = dot >= 0 ? String(n.name).slice(dot + 1).toLowerCase() : ''
      if (VIDEO_EXTS.has(ext)) video += 1
      else other += 1
      return
    }
    for (const c of n.children ?? []) walk(c)
  }
  walk(node)
  return video > 0 && video / (video + other) >= 0.3
}

class AutoHongguoService {
  private queue: Promise<unknown> = Promise.resolve()
  private shareRepo = new ShareRepository()

  /**
   * 入队一次「入库后自动红果富化」判定（内部自吞异常）。
   * 返回本条任务完成的 Promise（门槛不满足时立即 resolve）——供调用方把截帧兜底串在其后，
   * 保证「红果真实封面优先、截帧仅在红果查无时补」的确定性顺序。
   */
  enqueueAndWait(share: AutoShareInput): Promise<void> {
    const eligible =
      Boolean(share.tmdbMeta?.notFound) &&
      Boolean(cleanDisplayTitle(share.title)) &&
      !JAPANESE_RE.test(share.title || '') &&
      isVideoDominant(share.fileTree?.tree ?? null)
    if (!eligible) return Promise.resolve()

    const clean = cleanDisplayTitle(share.title)
    const task = this.queue
      .then(() => this.runOne(share, clean))
      .catch((e: any) => logWarn(`[AutoHongguo] 异常 ${String(share.id).slice(0, 8)}: ${String(e?.message || e).slice(0, 160)}`))
      .then(() => new Promise<void>((r) => setTimeout(r, AUTO_INTERVAL_MS)))
    // 串行链：下一条任务等本条完成；返回的 task 供截帧兜底串接
    this.queue = task
    return task
  }

  private async runOne(share: AutoShareInput, clean: string): Promise<void> {
    // 兜底复检：截帧或手动绑定可能已先写入海报/匹配 → 让位（posterPath 幂等）
    const fresh = await this.shareRepo.findOneWhere({ id: share.id })
    if (fresh) {
      const freshMeta = (fresh as any).tmdbMeta as TmdbMetaColumn | null
      const freshItems = await shareItemService.listShareItems(share.id)
      if (freshMeta?.posterPath || freshItems.some((it: any) => it.posterPath)) {
        logInfo(`[AutoHongguo] 跳过(已有海报) id=${String(share.id).slice(0, 8)}`)
        return
      }
    }

    const result = await hongguoProvider.search(clean, 'multi', 1)
    const first = result.results[0]
    if (!first) {
      logInfo(`[AutoHongguo] 查无 id=${String(share.id).slice(0, 8)} q=${clean.slice(0, 24)}`)
      return
    }
    const meta = await hongguoProvider.fetchDetail(first.externalId, 'tv')
    const status: MetaMatchStatus = metaMatchStatusOf(meta)
    await this.shareRepo.update(share.id, { tmdbMeta: meta, metaMatchStatus: status })
    await shareItemService.syncShareItems(share.id, meta, [])
    // 同步挂接作品卡（首页按 share_film_map 聚合）；缺这步会出现「条目有数据、首页无卡片」
    await filmService.attachShareFilms(share.id, meta, [])
    logInfo(`[AutoHongguo] 富化成功 id=${String(share.id).slice(0, 8)} title=${meta.title} poster=${meta.posterPath ? 'Y' : 'N'}`)
  }
}

export const autoHongguoService = new AutoHongguoService()
