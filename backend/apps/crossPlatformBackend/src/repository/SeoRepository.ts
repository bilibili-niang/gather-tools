import { Op, WhereOptions } from 'sequelize'
import SeoPushLog, {
  SeoEngine,
  SeoTriggerType
} from '@/schema/SeoPushLog'
import SeoUrlList, {
  SeoUrlSource,
  SeoUrlType
} from '@/schema/SeoUrlList'
import { BaseRepository } from './BaseRepository'
import { PaginationResult } from '@/types/common'

/**
 * 创建推送日志的入参
 */
export interface CreatePushLogData {
  triggerType: SeoTriggerType
  engine: SeoEngine
  urlCount: number
  successCount: number
  failCount: number
  /** JSON 字符串或逗号分隔的 URL 列表 */
  urlList: string
  errorMsg?: string | null
  durationMs?: number
}

/**
 * 推送日志查询条件
 */
export interface PushLogQuery {
  engine?: SeoEngine
  triggerType?: SeoTriggerType
  /** ISO 字符串 */
  startDate?: string
  /** ISO 字符串 */
  endDate?: string
}

/**
 * 创建/更新 URL 列表的入参（对象形态）
 */
export interface UpsertUrlData {
  url: string
  type: SeoUrlType
  source: SeoUrlSource
  isActive?: number
}

/**
 * 内部：PushLog 子类（封装 model，复用 BaseRepository 的 paginate/create/update 等）
 */
class PushLogRepo extends BaseRepository<SeoPushLog> {
  constructor() {
    super(SeoPushLog)
  }
}

/**
 * 内部：UrlList 子类（封装 model，复用 BaseRepository 的 paginate/create/update 等）
 */
class UrlListRepo extends BaseRepository<SeoUrlList> {
  constructor() {
    super(SeoUrlList)
  }

  /**
   * 查询所有 isActive=1 的 URL
   */
  async findActive(): Promise<SeoUrlList[]> {
    return await (this as any).model.findAll({
      where: { isActive: 1 },
      order: [['id', 'ASC']]
    })
  }

  /**
   * 按 URL 精确查找
   */
  async findByUrl(url: string): Promise<SeoUrlList | null> {
    return await (this as any).model.findOne({ where: { url } })
  }

  /**
   * 批量更新 lastPushedAt
   */
  async updateLastPushed(ids: number[], date: Date): Promise<void> {
    if (!ids || ids.length === 0) return
    await (this as any).model.update(
      { lastPushedAt: date },
      { where: { id: { [Op.in]: ids } } }
    )
  }
}

/**
 * 内部 Repository 单例
 */
const pushLogRepo = new PushLogRepo()
const urlListRepo = new UrlListRepo()

/**
 * SEO 聚合 Repository
 *
 * 集中暴露 6 个静态方法，方便上层（Controller / Service）单点导入：
 * - createPushLog / findPushLogList：推送日志
 * - getActiveUrls / upsertUrl / markPushed / findUrlByUrl：URL 列表
 *
 * 内部通过 BaseRepository<SeoPushLog> / BaseRepository<SeoUrlList> 复用
 * BaseRepository.paginate（返回 PaginationResult<T>：records/total/current/size/pages），
 * 完全对齐 backend-response-contract skill 的分页协议。
 */
export class SeoRepository {
  // ===================== 推送日志 =====================

  /**
   * 创建一条推送日志
   */
  static async createPushLog(data: CreatePushLogData): Promise<SeoPushLog> {
    return await pushLogRepo.create({
      triggerType: data.triggerType,
      engine: data.engine,
      urlCount: data.urlCount,
      successCount: data.successCount,
      failCount: data.failCount,
      urlList: data.urlList,
      errorMsg: data.errorMsg ?? null,
      durationMs: data.durationMs ?? 0
    } as any)
  }

  /**
   * 分页查询推送日志列表
   */
  static async findPushLogList(
    current: number,
    size: number,
    query: PushLogQuery = {}
  ): Promise<PaginationResult<SeoPushLog>> {
    const where: WhereOptions<SeoPushLog> = {}

    if (query.engine) {
      where.engine = query.engine
    }
    if (query.triggerType) {
      where.triggerType = query.triggerType
    }
    if (query.startDate || query.endDate) {
      const createdAt: any = {}
      if (query.startDate) {
        createdAt[Op.gte] = new Date(query.startDate)
      }
      if (query.endDate) {
        createdAt[Op.lte] = new Date(query.endDate)
      }
      where.createdAt = createdAt
    }

    return await pushLogRepo.paginate(
      { current, size },
      { where, order: [['createdAt', 'DESC']] }
    )
  }

  // ===================== URL 列表 =====================

  /**
   * 获取所有启用的 URL（isActive = 1）
   */
  static async getActiveUrls(): Promise<SeoUrlList[]> {
    return await urlListRepo.findActive()
  }

  /**
   * 按 URL 精确查找
   */
  static async findUrlByUrl(url: string): Promise<SeoUrlList | null> {
    return await urlListRepo.findByUrl(url)
  }

  /**
   * 创建或更新 URL
   *
   * 重载 1：upsertUrl(url, source) — 兼容 Controller 已写好的两参数调用
   *   - 仅传 url + source，其他字段使用默认值（type='static', isActive=1）
   *
   * 重载 2：upsertUrl(data: UpsertUrlData) — 完整对象入参
   */
  static async upsertUrl(arg1: string | UpsertUrlData, arg2?: string): Promise<SeoUrlList> {
    const data: UpsertUrlData =
      typeof arg1 === 'string'
        ? { url: arg1, type: 'static', source: (arg2 as SeoUrlSource) ?? 'hardcoded' }
        : arg1

    const existing = await SeoRepository.findUrlByUrl(data.url)
    if (existing) {
      await existing.update({
        type: data.type,
        source: data.source,
        isActive: data.isActive ?? existing.isActive
      })
      return existing
    }
    return await urlListRepo.create({
      url: data.url,
      type: data.type,
      source: data.source,
      isActive: data.isActive ?? 1,
      lastPushedAt: null
    } as any)
  }

  /**
   * 标记一批 URL 最近已推送（更新 lastPushedAt = NOW）
   * 入参是主键 id 数组
   */
  static async markPushed(urlIds: number[]): Promise<void> {
    await urlListRepo.updateLastPushed(urlIds, new Date())
  }
}

/**
 * 默认导出：实例（保留向后兼容）
 * 已存在的 Controller/Service 也可以继续 `SeoRepository.xxx(...)` 静态调用。
 */
export const seoRepository = SeoRepository
