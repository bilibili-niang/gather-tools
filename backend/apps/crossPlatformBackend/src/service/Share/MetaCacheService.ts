/**
 * MetaCacheService - 多来源元数据匹配结果持久缓存（0922 T5.2）
 *
 * 需求：.docs/09-22/网盘资源需求优化文档.md §12 T5
 * 用户诉求「之前收录过的信息存起来下次刮削复用」的落地件：provider 调用前先查表，
 * 命中则跳过外部 API；返回后 upsert 落表。进程内 LRU 仍是一级缓存（TmdbMetaService/titleMatcher 自带），
 * 本服务是二级持久缓存（重启不丢）。
 *
 * cacheKey 规范（与 schema 注释一致）：
 *   id:<externalId>  详情类（fetchDetail）
 *   q:<规范化查询词> 搜索类（trim + 小写 + 去空白，对齐 TmdbIngestService 查重口径）
 *
 * 只缓存正向结果（搜索类：结果数组；详情类：完整 JSON）——不缓存 notFound，
 * 避免 TMDB 后续新增条目被旧负结果挡住（负缓存继续走 per-resource notFound 重试期机制）。
 */
import { Op } from 'sequelize'
import TmdbMetaCache from '@/schema/share/TmdbMetaCache'
import { debug as logDebug, info as logInfo, warn as logWarn } from '@/config/log4j'

/** TTL（天）：影视/游戏元数据 30 天 */
const TTL_DAYS = 30

/** TTL 淘汰基准时间（纯函数，便于单测）：retrievedAt 早于该时间的行过期 */
export function cacheTtlDeadline(now: Date = new Date()): Date {
  return new Date(now.getTime() - TTL_DAYS * 86400000)
}

export const metaCacheKeys = {
  /** 详情类键 */
  id: (externalId: number | string) => `id:${externalId}`,
  /** 搜索类键（规范化：trim + 小写 + 去所有空白） */
  query: (q: string) => `q:${q.trim().toLowerCase().replace(/\s+/g, '')}`
}

export default class MetaCacheService {
  private putCount = 0
  /** 0922 T5.4：批次命中统计（get 时累计，summarize 读出并清零） */
  private stats = { hit: 0, miss: 0 }

  /** 查缓存；命中返回 meta，未命中/过期返回 null（命中时 hitCount +1，fire-and-forget） */
  async get(source: string, cacheKey: string): Promise<Record<string, unknown> | null> {
    try {
      const row = await TmdbMetaCache.findOne({ where: { source, cacheKey } })
      if (!row) {
        this.stats.miss += 1
        return null
      }
      const p = row.get({ plain: true }) as any
      if (Date.now() - new Date(p.retrievedAt).getTime() > TTL_DAYS * 86400000) {
        logDebug(`[MetaCache] miss(expired) source=${source} key=${cacheKey}`)
        return null
      }
      void TmdbMetaCache.increment('hitCount', { where: { id: p.id } }).catch(() => {})
      logDebug(`[MetaCache] hit source=${source} key=${cacheKey} hits=${Number(p.hitCount) + 1}`)
      this.stats.hit += 1
      return (p.meta ?? null) as Record<string, unknown> | null
    } catch (e: any) {
      logWarn(`[MetaCache] get 异常（降级放行） source=${source} key=${cacheKey}: ${String(e?.message || e).slice(0, 120)}`)
      return null
    }
  }

  /** 失效指定键（0922 T5.3：手动重绑/刷新匹配后调用，迫使下次刮削回源） */
  async invalidate(source: string, cacheKey: string): Promise<void> {
    try {
      const destroyed = await TmdbMetaCache.destroy({ where: { source, cacheKey } })
      if (destroyed > 0) logInfo(`[MetaCache] invalidate source=${source} key=${cacheKey}`)
    } catch (e: any) {
      logWarn(`[MetaCache] invalidate 异常（忽略）: ${String(e?.message || e).slice(0, 120)}`)
    }
  }

  /** 写缓存（upsert：存在则刷新 meta/retrievedAt）；每 20 次写顺手清理过期行（计数制，确定性触发） */
  async put(source: string, cacheKey: string, mediaType: string, meta: Record<string, unknown>): Promise<void> {
    try {
      const existing = await TmdbMetaCache.findOne({ where: { source, cacheKey } })
      if (existing) {
        await existing.update({ meta, mediaType, retrievedAt: new Date() })
      } else {
        await TmdbMetaCache.create({ source, cacheKey, mediaType, meta, retrievedAt: new Date(), hitCount: 0 } as any)
      }
      this.putCount += 1
      if (this.putCount % 20 === 0) void this.sweepExpired()
    } catch (e: any) {
      logWarn(`[MetaCache] put 异常（忽略） source=${source} key=${cacheKey}: ${String(e?.message || e).slice(0, 120)}`)
    }
  }

  /**
   * 批量任务结束的命中汇总（T5.4 观测）：读出并清零累计计数。
   * 在 batchEnrich / aiReview.runBatch 等批量入口结尾调用。
   */
  summarize(scope: string): void {
    const { hit, miss } = this.stats
    this.stats = { hit: 0, miss: 0 }
    const total = hit + miss
    if (total <= 0) return
    logInfo(`[MetaCache] summary scope=${scope} hit=${hit}/${total} (${Math.round((hit / total) * 100)}%)`)
  }

  /** 清理过期行（TTL 淘汰；概率触发，避免每次写都全表扫） */
  private async sweepExpired(): Promise<void> {
    try {
      const destroyed = await TmdbMetaCache.destroy({ where: { retrievedAt: { [Op.lt]: cacheTtlDeadline() } } })
      if (destroyed > 0) logInfo(`[MetaCache] sweep 清理过期行 ${destroyed} 条`)
    } catch (e: any) {
      logWarn(`[MetaCache] sweep 异常: ${String(e?.message || e).slice(0, 120)}`)
    }
  }
}

export const metaCacheService = new MetaCacheService()
