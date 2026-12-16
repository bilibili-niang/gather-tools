/**
 * 重复作品条目收敛服务（2026-12-07 作品重复卡根治·存量治理）。
 *
 * 背景：历史上富化 works 无 tmdbId 时按标题建 t: 条目，与主绑定 e: 条目并存，
 * 同一批资源被两卡重复计数（用户重绑后「源卡空、目标卡不涨」）。
 * P0 已在写路径堵住新增（primaryAdopt），本服务负责存量收敛。
 *
 * 算法（零外部搜索、精确、幂等）：
 * 1. 取一批 t: 条目（status=0）；
 * 2. 对每张 t: 条目取全部成员 shareId 集合 S_t；
 * 3. 查这些 share 上的其它条目边，统计候选 e: 条目（groupKey like 'e:%'）出现频次，取最高者 E；
 * 4. 仅当 S_t ⊆ E 的成员集合时才 mergeItem(t, E) —— 保证不会把「属于其它作品」的资源误搬；
 * 5. 分批 + 可 dry-run；合并走 shareItemService.mergeItem（边过继+evidence合并+删源行+缓存失效）。
 */
import { Op, type WhereOptions } from 'sequelize'
import ShareItem from '@/schema/share/ShareItem'
import ShareItemMap from '@/schema/share/ShareItemMap'
import { shareItemService } from '@/service/Share/ItemService'
import { info as logInfo, warn as logWarn } from '@/config/log4j'

export interface DedupSummary {
  scanned: number
  merged: number
  skipped: number
  failed: number
  details: Array<{ tItemId: string; targetId: string; movedEdges: number }>
}

export interface DedupOptions {
  /** 单次扫描 t: 条目上限（默认 100） */
  limit?: number
  /** 只评估不落库（默认 false） */
  dryRun?: boolean
  /** 指定 t: 条目 id 列表（单条验证用；传了则忽略 limit） */
  itemIds?: string[]
}

const DEFAULT_LIMIT = 100

export class ItemDedupService {
  private readonly logTag = '[ItemDedup]'

  /**
   * 扫描并收敛重复 t: 条目。
   * 判定「t 成员全部已属于某 e: 条目」用集合包含而非交集比例，宁可漏并不误并。
   */
  async run(options: DedupOptions = {}): Promise<DedupSummary> {
    const summary: DedupSummary = { scanned: 0, merged: 0, skipped: 0, failed: 0, details: [] }
    const where: WhereOptions = options.itemIds?.length
      ? { id: { [Op.in]: options.itemIds }, groupKey: { [Op.like]: 't:%' } }
      : { status: 0, groupKey: { [Op.like]: 't:%' } }
    const tItems = await ShareItem.findAll({
      where,
      attributes: ['id', 'groupKey', 'title'],
      limit: options.itemIds?.length ? undefined : Math.min(1000, Math.max(1, Number(options.limit) || DEFAULT_LIMIT)),
      raw: true
    }) as any[]
    summary.scanned = tItems.length

    for (const t of tItems) {
      try {
        const tEdges = await ShareItemMap.findAll({
          where: { itemId: t.id },
          attributes: ['shareId'],
          raw: true
        }) as any[]
        const sT = new Set<string>(tEdges.map((e) => String(e.shareId)))
        if (!sT.size) { summary.skipped++; continue }

        // 这些 share 上的 e: 条目候选频次统计
        const otherEdges = await ShareItemMap.findAll({
          where: { shareId: { [Op.in]: [...sT] }, itemId: { [Op.ne]: t.id } },
          attributes: ['itemId', 'shareId'],
          raw: true
        }) as any[]
        if (!otherEdges.length) { summary.skipped++; continue }
        const eIds = [...new Set(otherEdges.map((e) => String(e.itemId)))]
        const eRows = await ShareItem.findAll({
          where: { id: { [Op.in]: eIds }, groupKey: { [Op.like]: 'e:%' } },
          attributes: ['id', 'groupKey', 'title'],
          raw: true
        }) as any[]
        if (!eRows.length) { summary.skipped++; continue }

        // 只取「覆盖 S_t 全部成员」的候选（宁可漏并不误并），再按 title 短者优先选代表条目。
        // 不能先按覆盖数取 top1 再判全覆盖：top1 覆盖 2/3 而另有候选覆盖 3/3 时会漏收敛。
        const candidates = eRows.map((e) => {
          const covered = new Set(
            otherEdges.filter((x) => String(x.itemId) === String(e.id)).map((x) => String(x.shareId))
          )
          return { id: String(e.id), title: String(e.title ?? ''), covered }
        }).filter((c) => [...sT].every((sid) => c.covered.has(sid)))
        if (!candidates.length) { summary.skipped++; continue }
        // 全覆盖候选可能多个（合集资源）：优先选成员规模最接近 t: 卡的 e: 条目，
        // 避免把「单资源 t: 卡」并进「几十个资源的大合集 e: 卡」造成语义漂移。
        const sizeOf = async (id: string) => ShareItemMap.count({ where: { itemId: id } })
        const scored = await Promise.all(candidates.map(async (c) => ({ ...c, size: await sizeOf(c.id) })))
        scored.sort((a, b) => Math.abs(a.size - sT.size) - Math.abs(b.size - sT.size) || a.title.length - b.title.length)
        const best = scored[0]

        if (options.dryRun) {
          summary.merged++
          summary.details.push({ tItemId: String(t.id), targetId: best.id, movedEdges: sT.size })
          continue
        }
        const result = await shareItemService.mergeItem(String(t.id), best.id)
        summary.merged++
        summary.details.push({ tItemId: String(t.id), targetId: best.id, movedEdges: result.movedEdges })
      } catch (e) {
        summary.failed++
        logWarn(`${this.logTag} 收敛失败 tItem=${String(t.id)}`, { error: (e as Error).message })
      }
    }

    logInfo(
      `${this.logTag} 完成 scanned=${summary.scanned} merged=${summary.merged} skipped=${summary.skipped} failed=${summary.failed} dryRun=${options.dryRun === true}`
    )
    return summary
  }
}

export const itemDedupService = new ItemDedupService()
