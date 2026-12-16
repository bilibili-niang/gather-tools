/**
 * WorkAdminService - 作品管理后台（share_work 一行一部作品）
 *
 * 与 ItemService.listAdminItems 同构：管理视角全量（含隐藏作品），两段式批查统计成员数，
 * 不写原生 SQL（仓储纪律）——复杂排序字段在内存排，页长 ≤100 代价可忽略。
 *
 * 排序白名单：createdAt/updatedAt/title/kind/status 走 SQL；
 * itemCount/latestItemCreatedAt 走全量内存排（与 C 端 latestCreatedAt 同口径，便于核对）。
 * 编辑白名单：title/kind/status；写后 invalidateWorksCache 使 C 端即时收敛。
 */
import { Op, QueryTypes } from 'sequelize'
import sequelize from '@/config/db'
import ShareWork from '@/schema/share/ShareWork'
import ShareItem from '@/schema/share/ShareItem'
import type { ItemKind } from '@/schema/share/ShareItem'
import { invalidateWorksCache } from '@/service/Share/shared/worksCache'

/** 排序字段白名单（顺序即文档顺序，非法值回落默认） */
export const WORK_SORT_FIELDS = [
  'createdAt', 'updatedAt', 'title', 'kind', 'status', 'itemCount', 'latestItemCreatedAt'
] as const
export type WorkSortField = (typeof WORK_SORT_FIELDS)[number]

export function isWorkSortField(v: unknown): v is WorkSortField {
  return typeof v === 'string' && (WORK_SORT_FIELDS as readonly string[]).includes(v)
}

const WORK_ATTRIBUTES = ['id', 'kind', 'title', 'canonicalKey', 'status', 'createdAt', 'updatedAt']

interface WorkStat {
  itemCount: number
  latestItemCreatedAt: string | null
}

interface ListWorksParams {
  keyword?: string
  kind?: ItemKind
  status?: number
  sortField?: WorkSortField
  sortOrder?: 'asc' | 'desc'
  current: number
  size: number
}

interface WorkAdminRow extends Record<string, unknown> {
  id: string
  kind: string
  title: string
  canonicalKey: string
  status: number
  createdAt: Date | string
  updatedAt: Date | string
  itemCount: number
  latestItemCreatedAt: string | null
}

/** 两段式批查成员统计：按 workId 归集 item 数与成员最新 createdAt（与 C 端 latestCreatedAt 同口径） */
async function fillStats(rows: Array<Record<string, unknown>>): Promise<void> {
  if (!rows.length) return
  const ids = rows.map((r) => String(r.id))
  const stats = new Map<string, WorkStat>()
  const items = (await ShareItem.findAll({
    where: { workId: { [Op.in]: ids } },
    attributes: ['workId', 'createdAt'],
    raw: true
  })) as Array<{ workId: string; createdAt: Date | string }>

  for (const it of items) {
    const k = String(it.workId || '')
    const cur = stats.get(k) ?? { itemCount: 0, latestItemCreatedAt: null }
    cur.itemCount += 1
    if (!cur.latestItemCreatedAt || new Date(it.createdAt).getTime() > new Date(cur.latestItemCreatedAt).getTime()) {
      cur.latestItemCreatedAt = it.createdAt as string
    }
    stats.set(k, cur)
  }
  for (const r of rows) {
    const s = stats.get(String(r.id)) ?? { itemCount: 0, latestItemCreatedAt: null }
    r.itemCount = s.itemCount
    r.latestItemCreatedAt = s.latestItemCreatedAt
  }
}

/** 内存比较器：null 视为最小值，二级键 id 保证稳定 */
function compareValues(a: unknown, b: unknown, order: 'asc' | 'desc'): number {
  const av = a == null ? '' : a
  const bv = b == null ? '' : b
  let r: number
  if (typeof av === 'number' && typeof bv === 'number') r = av - bv
  else r = String(av).localeCompare(String(bv), 'zh-CN')
  if (av === '' && bv !== '') r = 1
  else if (av !== '' && bv === '') r = -1
  return order === 'asc' ? r : -r
}

class WorkAdminService {
  /**
   * 作品列表：管理视角全量（含隐藏），keyword LIKE title/canonicalKey，kind/status 过滤。
   * 默认 updatedAt DESC, id ASC；复杂排序字段两段式全量统计后内存排序再切片。
   */
  async listAdminWorks(params: ListWorksParams): Promise<{
    records: WorkAdminRow[]
    total: number
    current: number
    size: number
  }> {
    const where: Record<string | symbol, unknown> = {}
    const kw = String(params.keyword ?? '').trim()
    if (kw) {
      where[Op.or] = [
        { title: { [Op.like]: `%${kw}%` } },
        { canonicalKey: { [Op.like]: `%${kw}%` } }
      ]
    }
    if (params.kind) where.kind = params.kind
    if (params.status !== undefined) where.status = params.status

    const field: WorkSortField = params.sortField ?? 'updatedAt'
    const order = params.sortOrder ?? 'desc'
    const offset = (params.current - 1) * params.size
    const complexSort = field === 'itemCount' || field === 'latestItemCreatedAt'

    if (!complexSort) {
      const { rows, count } = await ShareWork.findAndCountAll({
        where,
        attributes: [...WORK_ATTRIBUTES],
        order: [[field, order === 'asc' ? 'ASC' : 'DESC'], ['id', 'ASC']],
        offset,
        limit: params.size
      })
      const records = rows.map((r) => r.get({ plain: true }) as unknown as WorkAdminRow)
      await fillStats(records)
      return { records, total: count, current: params.current, size: params.size }
    }

    // 复杂排序（2026-12-11 自测修复）：原实现全量拉 3.8 万作品 + 全量成员行内存排序，
    // 生产库实测单次 17~60s 且三连点击就压垮连接池。改为「SQL 聚合 + 索引排序 + 分页切片」：
    // share_item(workId) 有索引，JOIN 聚合计出 itemCount/MAX(createdAt) 后直接 ORDER BY LIMIT。
    const kwSql = String(params.keyword ?? '').trim()
    const whereParts: string[] = []
    const whereVals: any[] = []
    if (kwSql) {
      whereParts.push('(w.title LIKE ? OR w.canonicalKey LIKE ?)')
      whereVals.push(`%${kwSql}%`, `%${kwSql}%`)
    }
    if (params.kind) {
      whereParts.push('w.kind = ?')
      whereVals.push(params.kind)
    }
    if (params.status !== undefined) {
      whereParts.push('w.status = ?')
      whereVals.push(params.status)
    }
    const whereSql = whereParts.length ? `WHERE ${whereParts.join(' AND ')}` : ''
    const sortCol = field === 'itemCount' ? 'itemCount' : 'latestItemCreatedAt'
    const dir = order === 'asc' ? 'ASC' : 'DESC'

    const rows = (await sequelize.query(
      `SELECT w.id, w.kind, w.title, w.canonicalKey, w.status, w.createdAt, w.updatedAt,
              COUNT(i.id) AS itemCount, MAX(i.createdAt) AS latestItemCreatedAt
         FROM share_work w
         LEFT JOIN share_item i ON i.workId = w.id
         ${whereSql}
         GROUP BY w.id, w.kind, w.title, w.canonicalKey, w.status, w.createdAt, w.updatedAt
         ORDER BY ${sortCol} ${dir}, w.id ASC
         LIMIT ? OFFSET ?`,
      { replacements: [...whereVals, params.size, offset], type: QueryTypes.SELECT }
    )) as Array<Record<string, unknown>>

    const [{ total }] = (await sequelize.query(
      `SELECT COUNT(*) AS total FROM share_work w ${whereSql}`,
      { replacements: whereVals, type: QueryTypes.SELECT }
    )) as Array<{ total: number }>

    const records = rows.map((r) => ({
      ...r,
      itemCount: Number(r.itemCount ?? 0),
      latestItemCreatedAt: r.latestItemCreatedAt ? String(r.latestItemCreatedAt) : null
    })) as unknown as WorkAdminRow[]
    return { records, total: Number(total ?? 0), current: params.current, size: params.size }
  }

  /** 作品详情：作品全字段 + 成员条目概要（id/title/kind/createdAt，管理视角含隐藏） */
  async getAdminWorkDetail(id: string): Promise<Record<string, unknown> | null> {
    if (!id) return null
    const row = await ShareWork.findOne({ where: { id }, attributes: [...WORK_ATTRIBUTES], raw: true })
    if (!row) return null
    const plain = row as unknown as Record<string, unknown>
    await fillStats([plain])
    const members = (await ShareItem.findAll({
      where: { workId: id },
      attributes: ['id', 'title', 'kind', 'status', 'createdAt'],
      order: [['createdAt', 'DESC']],
      raw: true
    })) as unknown as Array<Record<string, unknown>>
    return { ...plain, items: members }
  }

  /**
   * 编辑作品（title/kind/status 白名单）：未知字段忽略；只提交变化字段以省一次写。
   * canonicalKey 不可编辑（身份一致性由重匹配维护）。写后失效 C 端作品聚合缓存。
   */
  async updateAdminWork(id: string, patch: {
    title?: string
    kind?: ItemKind
    status?: number
  }): Promise<Record<string, unknown> | null> {
    const work = await ShareWork.findOne({ where: { id } })
    if (!work) return null
    const changes: Record<string, unknown> = {}
    if (patch.title !== undefined && patch.title !== work.title) changes.title = patch.title
    if (patch.kind !== undefined && patch.kind !== work.kind) changes.kind = patch.kind
    if (patch.status !== undefined && patch.status !== work.status) changes.status = patch.status
    if (Object.keys(changes).length) {
      await ShareWork.update(changes, { where: { id } })
      invalidateWorksCache()
    }
    const updated = await ShareWork.findOne({ where: { id }, attributes: [...WORK_ATTRIBUTES], raw: true })
    const plain = updated as unknown as Record<string, unknown>
    await fillStats([plain])
    return plain
  }
}

export const workAdminService = new WorkAdminService()
