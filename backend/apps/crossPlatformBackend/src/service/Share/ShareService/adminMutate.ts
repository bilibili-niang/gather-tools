/**
 * ShareService 职责E：管理端写路径 + detail/reportView/publicViewByHash（2026-10-27 自 index.ts 平移拆分，纯移动不改逻辑）
 *
 * 原类方法转模块级导出函数，shareRepo 由 facade（index.ts）首参传入（this.shareRepo）；
 * 公开方法名/签名/返回值经 facade 委托保持不变。写路径失效入口 invalidateWorksCache /
 * invalidateSitemapCache 语义不变（worksCache 失效回调 facade 注册的 getWorksAggregate）。
 */

import { Op } from 'sequelize'
import Share from '@/schema/share/Share'
import ShareItem from '@/schema/share/ShareItem'
import ShareItemMap from '@/schema/share/ShareItemMap'
import ShareTagMap from '@/schema/share/ShareTagMap'
import ShareFilmMap from '@/schema/share/ShareFilmMap'
import { SHARE_STATUS } from '@/config/shareEnums'
import { partitionSoftDeletable } from './batchRemove'
import { partitionIllegalForOnline, ILLEGAL_REVIEW_STATUS } from './onlineGuard'
import type { ReviewStatusRow } from './onlineGuard'
import { shareTagService } from '@/service/Share/ShareTagService'
import { shareItemService } from '@/service/Share/ItemService'
import { filmService } from '@/service/Share/FilmService'
import { BusinessError } from '@behind/utils'
import { invalidateSitemapCache } from '@/service/Share/SeoSitemapService'
import { invalidateWorksCache } from '@/service/Share/shared/worksCache'
import { displayTitleOf } from '@/service/Share/shared/displayTitle'
import seq from '@/config/db'
import type ShareRepository from '@/repository/ShareRepository'
import { info as logInfo, warn as logWarn } from '@/config/log4j'

/**
 * 上架即推 SEO（2026-11-20 收录优化④）：把新上架资源的详情页 URL 立即推给
 * IndexNow / 百度，不必等次日 06:00 的全量 cron。
 *
 * fire-and-forget：推送是增强手段，任何失败都不该让上架主流程失败
 * （与 adminMutate 里 void tmdbMetaService.enrichShareLazy 同款口径）。
 *
 * @param ids 资源 id 列表（单条或批量上架共用）
 */
function notifySeoNewContent(ids: string[]): void {
  const paths = ids.filter(Boolean).map((id) => `/share/detail/${id}`)
  if (!paths.length) return
  // 动态 import 避免 SeoSitemapService ↔ 本文件的静态循环依赖
  void import('@/service/SeoCronService')
    .then(({ seoCronService }) => seoCronService.pushNewContent(paths))
    .then((summary) => {
      const totalOk = summary.engines.reduce((sum, e) => sum + e.ok, 0)
      logInfo(
        `[ShareService] 上架即推完成：${paths.length} 条路径 × ${summary.engines.length} 引擎，ok 合计 ${totalOk}（${summary.durationMs}ms）`
      )
    })
    .catch((err) => {
      logWarn(`[ShareService] 上架即推失败（不影响上架）: ${(err as Error).message}`)
    })
}

/**
 * P0-2：查待上架行的 AI 审查状态并划分「可上架 / 违规拦截」。
 * 单条与批量共用，paranoid:false 覆盖软删行（adminRestore 恢复前也要拦）。
 * 查不到行不拦截（保持原逻辑：后续 update/restore 自行决定 affected）。
 *
 * @throws BusinessError(409) 单条模式命中违规时抛出（fail fast，不写库、不推 SEO）
 */
async function partitionOnlineByIds(
  ids: string[],
  single: boolean
): Promise<{ okIds: string[]; blockedIds: string[] }> {
  const rows = ids.length
    ? await Share.findAll({
        where: { id: ids },
        attributes: ['id', 'aiReviewStatus'],
        paranoid: false,
        raw: true,
      } as any)
    : []
  const { okIds, blockedIds } = partitionIllegalForOnline(ids, rows as ReviewStatusRow[])
  if (single && blockedIds.length) {
    throw new BusinessError('资源已被 AI 判定违规，禁止直接上架；请先执行 AI 识别复核', 409)
  }
  return { okIds, blockedIds }
}

/** 详情（纯读，浏览计数走 reportView 显式上报；C 端口径：下架/删除资源一律不可见） */
export async function detail(shareRepo: ShareRepository, id: string) {
  const share = await shareRepo.findById(id)
  if (!share) throw new BusinessError('分享不存在', 404)
  const status = (share as any).status
  if (status === SHARE_STATUS.DELETED) {
    throw new BusinessError('分享已被删除', 404)
  }
  if (status === SHARE_STATUS.OFFLINE) {
    throw new BusinessError('资源已下架', 404)
  }

  const plain = share.get({ plain: true }) as any
  // 2026-11-25 详情提速（B 方案）：三项彼此独立，原串行 = 3 次远程库往返；
  // 改 Promise.all 并行后详情接口省 2 个 RTT（C 端详情页「加载慢」排查）。
  // 各字段语义不变：
  // - tags：资源标签 chips
  // - worksFilms：C 端「包含作品」区块，资源 ↔ 作品边（多季资源逐季一条）；字段名与管理端
  //   adminDetail 对齐——前端 detail 页 worksOfShare 早已按此消费，此前 C 端接口不带该字段导致区块永不渲染
  // - shareItems：item 化（.docs/09-22 步骤5）详情内容清单（evidence.paths 多路径）；
  //   前端 ContentList 优先消费 shareItems，切稳后旧字段下线；0923 规范化后返回 plain 数组
  //   （元素无 .get，旧 map 会在运行时 TypeError）
  const [tags, worksFilms, shareItems] = await Promise.all([
    shareTagService.getShareTags(id),
    shareRepo.findShareWorks(id),
    shareItemService.listShareItems(id),
  ])
  plain.tags = tags
  plain.worksFilms = worksFilms
  plain.shareItems = shareItems
  // 2026-12-04 displayTitle 三端一致：详情页 h1 与小程序详情共用（mismatch/占位 meta 降级清洗原文）
  plain.displayTitle = displayTitleOf({
    shareTitle: plain.title,
    tmdbTitle: plain.tmdbMeta?.title,
    tmdbId: plain.tmdbMeta?.tmdbId,
    tmdbNotFound: plain.tmdbMeta?.notFound,
    aiReviewResult: plain.aiReviewResult
  })
  return plain
}

/** 浏览上报（显式计数）：C 端页面（详情页/作品页）实测浏览时调用，原子 +1；口径与 detail 一致，下架/删除不可计 */
export async function reportView(shareRepo: ShareRepository, id: string) {
  const share = await shareRepo.findById(id)
  if (!share) throw new BusinessError('分享不存在', 404)
  const status = (share as any).status
  if (status === SHARE_STATUS.DELETED) {
    throw new BusinessError('分享已被删除', 404)
  }
  if (status === SHARE_STATUS.OFFLINE) {
    throw new BusinessError('资源已下架', 404)
  }

  // 原子 +1（避免并发覆盖）
  await seq.transaction(async transaction => {
    await shareRepo.incrementViewCount(id, transaction)
  })
}

/** 后台设置运营状态（上架/下架互转；查找带 paranoid:false 兼容软删行恢复前操作） */
export async function adminSetStatus(shareRepo: ShareRepository, id: string, status: number) {
  const share = await shareRepo.findById(id, { paranoid: false })
  if (!share) throw new BusinessError('分享不存在', 404)
  // P0-2：上架方向硬拦截违规行（命中抛 409，不写库、不推 SEO）；下架方向不受影响
  if (status === SHARE_STATUS.ONLINE) await partitionOnlineByIds([id], true)
  const updated = await shareRepo.update(id, { status } as any)
  // 2026-12-09：上/下架直接改变在线口径，受影响影片计数按实况重算（此前只在挂接时刷，上下架不刷 → 偏高漂移）
  await filmService.refreshOnlineCountForShares([id])
  invalidateWorksCache()
  // 上架即推（2026-11-20 收录优化④）：fire-and-forget，失败不影响上架主流程
  if (status === SHARE_STATUS.ONLINE) notifySeoNewContent([id])
  return updated
}

/**
 * 后台删除（单条）：paranoid 软删写 deletedAt（非 status 状态位）。
 * C 端所有查询由 paranoid 自动滤掉软删行；管理端列表/详情带 paranoid:false 仍可见可恢复
 */
export async function adminRemove(shareRepo: ShareRepository, id: string) {
  const share = await shareRepo.findById(id, { paranoid: false })
  if (!share) throw new BusinessError('分享不存在', 404)
  await share.destroy()
  // 2026-12-09：软删即从 C 端口径消失，受影响影片计数需重算（此前漏刷是漂移主因之一）
  await filmService.refreshOnlineCountForShares([id])
  invalidateWorksCache()
  return { id }
}

/**
 * 后台批量软删（0925 用户需求梳理 P1-4：2.5 万导入数据的空壳资源原先只能单条删）。
 * 2026-10-26 批量化（全栈优化整改 A1）：原逐条 findById+destroy 在 ≤500 条时产生
 * ≈2N 次查询——对照 adminBatchHardDelete 集合运算模式改固定 2 条 SQL（筛活行 + paranoid 批量软删）。
 * 划分口径抽纯函数 partitionSoftDeletable（./batchRemove，单测直连不连 DB）；
 * 软删行可被 adminBatchRestore 恢复，语义与单条 adminRemove 一致。
 */
export async function adminBatchRemove(shareRepo: ShareRepository, ids: string[]) {
  if (!ids.length) return { deleted: 0, skipped: 0 }
  const targets = await Share.findAll({
    where: { id: ids, deletedAt: null },
    paranoid: false,
    attributes: ['id']
  })
  const { toDelete, skipped } = partitionSoftDeletable(
    ids,
    targets.map((t) => String((t as any).id))
  )
  if (toDelete.length) {
    await Share.destroy({ where: { id: toDelete } })
    // 2026-12-09：批量软删后统一重算受影响影片（一条 SQL 覆盖，500 条毫秒级）
    await filmService.refreshOnlineCountForShares(toDelete)
    invalidateSitemapCache()
    invalidateWorksCache()
  }
  return { deleted: toDelete.length, skipped }
}

/**
 * 后台批量恢复软删行（回收站找回，与批量软删/批量硬删除成对；此前只能逐条点「还原」）。
 * paranoid restore 只命中 deletedAt 非空的行（活行/不存在自然跳过），恢复后与单条
 * adminRestore 同语义复位上架；skipped = ids 中不在软删态的条数。
 */
export async function adminBatchRestore(shareRepo: ShareRepository, ids: string[]) {
  if (!ids.length) throw new BusinessError('未选择任何记录', 400)
  // P0-2：先在 restore 前过滤违规行（恢复即上架），命中计入 blocked 并跳过，避免部分写
  const { okIds, blockedIds } = await partitionOnlineByIds(ids, false)
  if (!okIds.length) return { restored: 0, skipped: 0, blocked: blockedIds }
  const restored = await shareRepo.restoreByIds(okIds)
  if (restored > 0) {
    await shareRepo.updateWhere(
      { status: SHARE_STATUS.ONLINE },
      { id: okIds, deletedAt: null }
    )
    // 2026-12-09：批量恢复后统一重算受影响影片
    await filmService.refreshOnlineCountForShares(okIds)
    invalidateSitemapCache()
    invalidateWorksCache()
  }
  return { restored, skipped: okIds.length - restored, blocked: blockedIds }
}

/**
 * 硬删除前清理该资源的全部关联边：条目边删完后对「剩余边数=0」的条目连带硬删孤儿行
 * （与 ItemService.removeEdge 同语义，防 C 端首页出现无主垃圾条目）；标签/影片（legacy）边直接删。
 * share_report 保留（审计痕迹；查询不联表 share，悬挂引用无害）。
 */
async function purgeShareRelations(id: string): Promise<{ orphanItems: number; filmIds: string[] }> {
  const edges = await ShareItemMap.findAll({ where: { shareId: id }, attributes: ['itemId'], raw: true })
  const itemIds = [...new Set(edges.map((e: any) => String(e.itemId)))]
  await ShareItemMap.destroy({ where: { shareId: id } })
  let orphanItems = 0
  for (const itemId of itemIds) {
    const rest = await ShareItemMap.count({ where: { itemId } })
    if (rest === 0) {
      await ShareItem.destroy({ where: { id: itemId } })
      orphanItems++
    }
  }
  await ShareTagMap.destroy({ where: { shareId: id } })
  // 2026-12-09 计数漂移治本：删边前先把受影响影片取出来，删完才能按 filmId 算 0
  const filmEdges = await ShareFilmMap.findAll({ where: { shareId: id }, attributes: ['filmId'], raw: true })
  const filmIds = [...new Set(filmEdges.map((e: any) => String(e.filmId)))]
  await ShareFilmMap.destroy({ where: { shareId: id } })
  return { orphanItems, filmIds }
}

/**
 * 后台硬删除（2026-09-30 用户需求：详情页管理员可直接彻底清除，单条 + 批量共用清理链）。
 * 单条 = 管理员显式指定 id + 前端确认弹窗，任意状态行（含下架未删）均可直接物理清除；
 * 批量 = 回收站清理语义，仅已软删行生效（adminBatchHardDelete 内跳过活行）。
 */
export async function adminHardDelete(shareRepo: ShareRepository, id: string) {
  const share = await shareRepo.findById(id, { paranoid: false })
  if (!share) throw new BusinessError('分享不存在', 404)
  const { orphanItems, filmIds } = await purgeShareRelations(id)
  await share.destroy({ force: true })
  // 2026-12-09：硬删即该资源下线，受影响影片在线版本数按实况重算（边已删，只能按 filmId 兜底）
  await filmService.refreshOnlineCountBulk(filmIds)
  logInfo(`[ShareService] 硬删除 shareId=${id.slice(0, 8)} 孤儿条目=${orphanItems} 重算影片=${filmIds.length}`)
  invalidateWorksCache()
  return { id, orphanItems }
}

/** 后台批量硬删除（多选；仅已软删行生效，未删/不存在自动跳过计入 skipped）。
 *  2026-10-06 批量化：逐条循环（每条查行→清关联→逐个判孤儿→删）在数百条时
 *  接口挂数十秒——改集合运算 + 事务，500 条毫秒级完成 */
export async function adminBatchHardDelete(shareRepo: ShareRepository, ids: string[]) {
  // 1. 筛出已软删行（未删/不存在 → skipped）——BaseRepository.findAll 直用，不再强转取 model
  const targets = await shareRepo.findAll({
    where: { id: ids, deletedAt: { [Op.ne]: null } },
    paranoid: false,
    attributes: ['id']
  })
  const toDelete = targets.map((t) => String(t.id))
  const skipped = ids.length - toDelete.length
  if (!toDelete.length) return { deleted: 0, skipped }

  // 2. 受影响条目边 → 删边
  const edges = await ShareItemMap.findAll({ where: { shareId: toDelete }, attributes: ['itemId'], raw: true })
  const touchedItemIds = [...new Set(edges.map((e: any) => String(e.itemId)))]
  await ShareItemMap.destroy({ where: { shareId: toDelete } })

  // 3. 孤儿条目：删边后不再被任何 share 引用的（集合差集，替代逐条 count）
  const kept = touchedItemIds.length
    ? await ShareItemMap.findAll({
        where: { itemId: touchedItemIds, shareId: { [Op.notIn]: toDelete } },
        attributes: ['itemId'],
        group: ['itemId'],
        raw: true,
      })
    : []
  const keptSet = new Set(kept.map((k: any) => String(k.itemId)))
  const orphans = touchedItemIds.filter((id) => !keptSet.has(id))
  if (orphans.length) await ShareItem.destroy({ where: { id: orphans } })

  // 4. 标签/影片关联清理 + 主行批量物理删除（事务保证原子性；seq 即 config/db 单例）
  // 2026-12-09：删边前先取受影响影片，事务提交后统一重算在线版本数
  const filmEdges = await ShareFilmMap.findAll({ where: { shareId: toDelete }, attributes: ['filmId'], raw: true })
  const touchedFilmIds = [...new Set(filmEdges.map((e: any) => String(e.filmId)))]
  await seq.transaction(async (t) => {
    await ShareTagMap.destroy({ where: { shareId: toDelete }, transaction: t })
    await ShareFilmMap.destroy({ where: { shareId: toDelete }, transaction: t })
    await Share.destroy({ where: { id: toDelete }, force: true, transaction: t })
  })
  await filmService.refreshOnlineCountBulk(touchedFilmIds)

  logInfo(`[ShareService] 批量硬删除 ${toDelete.length} 条（跳过 ${skipped}，孤儿条目 ${orphans.length}）`)
  invalidateWorksCache()
  return { deleted: toDelete.length, skipped }
}

/** 后台恢复软删行：restore() 清 deletedAt 并复位上架（前端「恢复」按钮对软删行也走这里） */
export async function adminRestore(shareRepo: ShareRepository, id: string) {
  const share = await shareRepo.findById(id, { paranoid: false })
  if (!share) throw new BusinessError('分享不存在', 404)
  // P0-2：恢复即上架，restore 前校验违规行（命中抛 409，不 restore、不 invalidate、不推 SEO）
  await partitionOnlineByIds([id], true)
  await share.restore()
  invalidateSitemapCache()
  invalidateWorksCache()
  // 恢复即上架，同样立即推（2026-11-20 收录优化④）
  notifySeoNewContent([id])
  const restored = await shareRepo.update(id, { status: SHARE_STATUS.ONLINE } as any)
  // 2026-12-09：恢复后重新进入在线口径，受影响影片计数重算
  await filmService.refreshOnlineCountForShares([id])
  return restored
}

/**
 * C 端公开页按 urlHash 取上架行并自增浏览量（2026-10-27 自 controller 动态 import 强转下沉，
 * 消 controller→db 直连；viewCount 原子 increment 避免并发丢计数）。
 * null = 不存在或已下架（由调用方统一 404，不区分两种情况防 id 枚举）。
 */
export async function publicViewByHash(shareRepo: ShareRepository, urlHash: string): Promise<Share | null> {
  const record = await shareRepo.findOnlineByHash(urlHash)
  if (!record) return null
  await shareRepo.incrementViewCount(record.id)
  return record
}

/**
 * 后台批量上架/下架（管理端多选操作）
 * 仅允许 ONLINE/OFFLINE 互转；已删除行由 paranoid 条件自然排除，
 * 批量删除是破坏性动作，不开放（单条删除走既有 remove 接口）
 * @returns affected 实际更新行数
 */
export async function adminBatchSetStatus(shareRepo: ShareRepository, ids: string[], status: number) {
  if (!ids.length) throw new BusinessError('未选择任何记录', 400)
  if (status !== SHARE_STATUS.ONLINE && status !== SHARE_STATUS.OFFLINE) {
    throw new BusinessError('批量操作仅支持上架/下架', 400)
  }
  // P0-2：仅上架方向查库过滤违规行（下架方向零额外查询、不受守卫影响）；SEO 只推实际更新的 okIds
  const isOnline = status === SHARE_STATUS.ONLINE
  const { okIds, blockedIds } = isOnline
    ? await partitionOnlineByIds(ids, false)
    : { okIds: ids, blockedIds: [] as string[] }
  if (!okIds.length) return { affected: 0, blocked: blockedIds }
  const affected = await shareRepo.updateWhere({ status }, { id: okIds, deletedAt: null })
  if (affected > 0) {
    // 2026-12-09：批量上/下架同样改变在线口径，统一重算受影响影片
    await filmService.refreshOnlineCountForShares(okIds)
    invalidateSitemapCache()
    invalidateWorksCache()
    // 批量上架即推（2026-11-20 收录优化④）：一次推整批，fire-and-forget
    if (status === SHARE_STATUS.ONLINE) notifySeoNewContent(okIds)
  }
  return { affected, blocked: blockedIds }
}
