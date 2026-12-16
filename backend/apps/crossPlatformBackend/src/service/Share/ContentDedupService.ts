/**
 * 同内容冗余去重服务（2026-10-13 用户确认上线的判定口径常驻化）
 *
 * 判定（四重相同 = 同一文件重发，标题仅展示不参与判定）：
 *   同平台 + treeTotalSize 相同 + treeFileCount 相同 + 树内首文件名逐字相同
 * 处置：组内保留「最新活链」一条，其余 status=1 下架；
 *       下架原因双写 aiReviewResult.dedup* 与 linkCheckReason（管理端列表直接可见）。
 * 规模参考：上线时全库首扫 154 组 / 159 条。
 */
import { Op, fn, col, literal } from 'sequelize'
import db from '@/config/db'
import { info as logInfo } from '@/config/log4j'

export interface DedupGroupRow {
  platform: string
  treeTotalSize: number
  treeFileCount: number
  fname: string
  orderedIds: string[]
}

export interface DedupSummary {
  groups: number
  offline: number
  /** 组内保留的代表行 id */
  kept: number
}

export class ContentDedupService {
  /**
   * 找冗余组：同平台+同 size+同文件数+同首文件名，组内按「活链优先、创建时间倒序」排好序。
   * 只比有真树（size>0 且文件数>0）的行——占位/空树的 0 尺寸行不参与（历史教训：混入不同影片假阳性）。
   */
  async findRedundantGroups(): Promise<DedupGroupRow[]> {
    const Share = db.models.Share
    const fnameExpr = literal(
      `JSON_UNQUOTE(JSON_EXTRACT(\`${Share.getTableName() as string}\`.\`fileTree\`,'$.tree.children[0].name'))`
    )
    const rows = (await Share.findAll({
      where: { deletedAt: null, status: 0, hasTree: 1, treeTotalSize: { [Op.gt]: 0 }, treeFileCount: { [Op.gt]: 0 } },
      attributes: [
        'platform',
        'treeTotalSize',
        'treeFileCount',
        [fnameExpr, 'fname'],
        [fn('GROUP_CONCAT', literal('id ORDER BY linkStatus=1 DESC, createdAt DESC SEPARATOR \',\'')), 'orderedIds'],
        [fn('COUNT', col(`${Share.getTableName() as string}.id`)), 'n']
      ],
      group: ['platform', 'treeTotalSize', 'treeFileCount', fnameExpr as unknown as string],
      having: literal('COUNT(*) > 1'),
      raw: true
    } as never)) as unknown as Array<{ platform: string; treeTotalSize: number; treeFileCount: number; fname: string; orderedIds: string }>

    return rows.map(r => ({
      platform: r.platform,
      treeTotalSize: Number(r.treeTotalSize),
      treeFileCount: Number(r.treeFileCount),
      fname: r.fname,
      orderedIds: String(r.orderedIds).split(',')
    }))
  }

  /** 对单组执行去重：首位保留，其余下架并写原因。返回实际下架数 */
  async applyGroup(group: DedupGroupRow): Promise<number> {
    const Share = db.models.Share
    const offlineIds = group.orderedIds.slice(1)
    if (offlineIds.length === 0) return 0
    const reason = `同内容冗余去重：与同平台下「同文件大小(${group.treeTotalSize}B)+同文件名(${String(group.fname).slice(0, 60)})」的其他链接重复，组内保留最新活链，本条下架（可恢复）`
    const [affected] = (await Share.update(
      {
        status: 1,
        linkCheckReason: reason,
        aiReviewResult: {
          dedupOffline: 'same-content-dedup',
          dedupGroup: { platform: group.platform, treeTotalSize: group.treeTotalSize, treeFileCount: group.treeFileCount, firstFileName: group.fname },
          dedupNote: '组内保留最新活链，本条为冗余副本下架（可恢复）'
        },
        aiReviewedAt: new Date()
      } as never,
      { where: { id: offlineIds, status: 0 } } as never
    )) as unknown as [number]
    return affected
  }

  /** 任务入口：全量扫描 + 去重，返回汇总 */
  async run(): Promise<DedupSummary> {
    const groups = await this.findRedundantGroups()
    let offline = 0
    let kept = 0
    for (const g of groups) {
      offline += await this.applyGroup(g)
      kept += 1
    }
    const summary: DedupSummary = { groups: groups.length, offline, kept }
    logInfo(`[ContentDedup] 扫描 ${groups.length} 组冗余，下架 ${offline} 条`)
    return summary
  }
}

export const contentDedupService = new ContentDedupService()
