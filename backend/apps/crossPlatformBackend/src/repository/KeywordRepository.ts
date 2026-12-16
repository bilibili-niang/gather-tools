/**
 * 关键词 Repository
 *
 * 提供：
 * 1. 查找或创建关键词记录
 * 2. 查询最近 N 天用过的关键词（冷却）
 * 3. 更新最后使用时间
 * 4. 更新统计字段
 * 5. 检查并禁用无效关键词
 */

import { Op } from 'sequelize'
import crypto from 'crypto'
import { BaseRepository } from './BaseRepository'
import Keyword from '@/schema/panCrawl/Keyword'

/** 规范化标题：去除首尾空格、合并内部空格、转小写 */
export const normalizeTitle = (title: string): string => {
  return title.trim().replace(/\s+/g, '').toLowerCase()
}

export default class KeywordRepository extends BaseRepository<Keyword> {
  constructor() {
    super(Keyword)
  }

  /** 查找或创建关键词记录 */
  async findOrCreate(keyword: string, source: string, sourceDetail?: string) {
    const normalized = normalizeTitle(keyword)
    const keywordHash = this.generateHash(normalized)

    const existing = await this.model.findOne({
      where: { keywordHash, deletedAt: null } as any
    })

    if (existing) {
      return { keyword: existing, created: false }
    }

    const created = await this.model.create({
      keyword,
      normalizedKeyword: normalized,
      keywordHash,
      source,
      sourceDetail
    } as any)

    return { keyword: created, created: true }
  }

  /** 查询最近 N 天用过的关键词（用于冷却） */
  async findRecentUsed(days: number): Promise<Set<string>> {
    // 冷却窗口锚点用应用侧时钟（方案 A 后连接层 UTC，Date 序列化读写对称，不再依赖 DB NOW()）
    const since = new Date(Date.now() - Math.max(0, Math.floor(days)) * 86400_000)
    const rows = await this.model.findAll({
      where: {
        lastUsedAt: { [Op.gte]: since },
        status: 'active',
        deletedAt: null
      } as any,
      attributes: ['normalizedKeyword'],
      raw: true
    }) as Array<{ normalizedKeyword: string }>

    return new Set(rows.map(r => r.normalizedKeyword))
  }

  /** 更新最后使用时间（usedCount 原子自增走 increment；与标记更新分两条，字段间无一致性约束） */
  async updateLastUsed(keywordId: string, taskId: string) {
    await this.model.update(
      { lastUsedAt: new Date(), lastTaskId: taskId } as any,
      { where: { id: keywordId } as any }
    )
    await this.model.increment({ usedCount: 1 }, { where: { id: keywordId } } as any)
  }

  /** 更新统计字段（increment 字段→增量对象，生成 SET x = x + n 原子累加，替代 literal） */
  async updateStats(keywordId: string, stats: {
    searchCount?: number
    successCount?: number
    linkCount?: number
    importCount?: number
  }) {
    const inc: Record<string, number> = {}
    if (stats.searchCount) inc.searchCount = stats.searchCount
    if (stats.successCount) inc.successCount = stats.successCount
    if (stats.linkCount) inc.linkCount = stats.linkCount
    if (stats.importCount) inc.importCount = stats.importCount
    if (Object.keys(inc).length === 0) return

    await this.model.increment(inc, { where: { id: keywordId } } as any)
  }

  /** 检查并禁用无效关键词（成功率过低） */
  async checkAndDisable(keywordId: string) {
    const keyword = await this.findById(keywordId)
    if (!keyword) return

    const kw = keyword as any
    const successRate = kw.searchCount > 0
      ? kw.successCount / kw.searchCount
      : 0

    // 搜索次数 >= 3 且成功率 < 20% 时禁用
    if (kw.searchCount >= 3 && successRate < 0.2) {
      await this.model.update(
        {
          status: 'disabled',
          disabledReason: `成功率过低: ${(successRate * 100).toFixed(1)}%`,
          disabledAt: new Date()
        } as any,
        { where: { id: keywordId } as any }
      )
    }
  }

  /** 按规范化关键词查找 */
  async findByNormalized(normalized: string) {
    return this.model.findOne({
      where: { normalizedKeyword: normalized, deletedAt: null } as any
    })
  }

  /** 生成 hash */
  private generateHash(text: string): string {
    return crypto.createHash('sha256').update(text).digest('hex')
  }
}
