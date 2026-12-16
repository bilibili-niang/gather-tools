/**
 * 搜索闸门共享状态（2026-11-19）— 纯模块（worksCache 同款定位）
 *
 * 被 ShareRepository（buildPublicScopeWhereSync 的 gates 缺省读取）与
 * ShareSearchGateService（管理端读写）共用；本模块不 import 任何 service，
 * 避免 repo → service 反向依赖（itemGroupKey 先例）。
 *
 * 存储：cron_config KV，key = 'share_search_gates'；读取带 30s 进程内缓存
 * （C 端热路径每请求查 DB 不可接受）；失败逐字段回退默认口径——宁收不放。
 */

import CronConfigRepository from '@/repository/CronConfigRepository'
import { SHARE_SOURCE_TYPE } from '@/config/shareEnums'
import { info as logInfo, warn as logWarn } from '@/config/log4j'

/** 公开查询闸门（ShareRepository.buildPublicScopeWhereSync 消费；与 PUT body 同形） */
export interface PublicScopeGates {
  /** hasTree 门槛：true=仅有树/MAGNET/有条目边资源可见（历史口径）；false=无树爬取资源也进公开搜索 */
  requireHasTree: boolean
  /** 上架门槛：true=仅 status=ONLINE 可见（历史口径）；false=下架资源也可见（高危） */
  requireOnline: boolean
  /** sourceType 白名单：默认 crawl+import；可追加 excel（人工收录行） */
  sourceTypes: Array<'crawl' | 'import' | 'excel'>
}

export const SEARCH_GATES_CONFIG_KEY = 'share_search_gates'
const CACHE_TTL_MS = 30 * 1000

/** 默认口径 = 与历史硬编码逐字等价（改这里就是改全局兜底） */
export const DEFAULT_SEARCH_GATES: PublicScopeGates = {
  requireHasTree: true,
  requireOnline: true,
  sourceTypes: [SHARE_SOURCE_TYPE.CRAWL, SHARE_SOURCE_TYPE.IMPORT]
}

const VALID_SOURCE_TYPES: ReadonlySet<string> = new Set(['crawl', 'import', 'excel'])

/** 逐字段清洗：非法值回退默认（宁收不放）；degraded=true 表示库里有脏配置（观测用） */
export function sanitizeSearchGates(raw: unknown): { gates: PublicScopeGates; degraded: boolean } {
  const rawObj = (raw ?? {}) as Record<string, unknown>
  const sourceTypes = Array.isArray(rawObj.sourceTypes)
    ? (rawObj.sourceTypes.filter((t) => VALID_SOURCE_TYPES.has(String(t))) as PublicScopeGates['sourceTypes'])
    : []
  const gates: PublicScopeGates = {
    requireHasTree: typeof rawObj.requireHasTree === 'boolean' ? rawObj.requireHasTree : DEFAULT_SEARCH_GATES.requireHasTree,
    requireOnline: typeof rawObj.requireOnline === 'boolean' ? rawObj.requireOnline : DEFAULT_SEARCH_GATES.requireOnline,
    // 空数组按「口径损坏」处理回默认（公开列表永远需要至少一个来源）
    sourceTypes: sourceTypes.length ? [...new Set(sourceTypes)] : [...DEFAULT_SEARCH_GATES.sourceTypes]
  }
  const degraded =
    gates.requireHasTree !== rawObj.requireHasTree ||
    gates.requireOnline !== rawObj.requireOnline ||
    gates.sourceTypes.length !== (Array.isArray(rawObj.sourceTypes) ? rawObj.sourceTypes.length : -1)
  return { gates, degraded }
}

const cacheState: { value: PublicScopeGates | null; at: number } = { value: null, at: 0 }

/** 热路径读（30s 缓存；DB 失败回默认并 warn——公开搜索不因配置表故障挂掉） */
export async function getShareSearchGates(): Promise<PublicScopeGates> {
  if (cacheState.value && Date.now() - cacheState.at < CACHE_TTL_MS) return cacheState.value
  try {
    const raw = await new CronConfigRepository().getJson<unknown>(SEARCH_GATES_CONFIG_KEY, null)
    const { gates, degraded } = sanitizeSearchGates(raw)
    // 未配置（raw=null）时 degraded=true 属正常状态，不告警；只在有脏数据时告警
    if (degraded && raw != null) logWarn(`[ShareSearchGate] 配置存在非法字段已回退默认: ${JSON.stringify(raw)}`)
    cacheState.value = gates
    cacheState.at = Date.now()
    return gates
  } catch (e) {
    logWarn(`[ShareSearchGate] 读取配置失败（回退默认口径）: ${(e as Error).message}`)
    return { ...DEFAULT_SEARCH_GATES }
  }
}

/** 管理端读（GET 接口）：绕缓存回源 + updatedAt；库里无配置时不回填缓存（保持「未配置过」语义） */
export async function readSearchGatesFromDb(): Promise<{ gates: PublicScopeGates; updatedAt: string | null; configured: boolean }> {
  cacheState.value = null
  const repo = new CronConfigRepository()
  const raw = await repo.getJson<unknown>(SEARCH_GATES_CONFIG_KEY, null)
  const { gates } = sanitizeSearchGates(raw)
  const row = (await repo.findByKey(SEARCH_GATES_CONFIG_KEY)) as { updatedAt?: Date } | null
  const configured = raw != null
  if (configured) {
    cacheState.value = gates
    cacheState.at = Date.now()
  }
  return { gates, updatedAt: row?.updatedAt ? new Date(row.updatedAt).toISOString() : null, configured }
}

/** 保存（PUT 接口）：清洗后全量替换 + 回填缓存 */
export async function saveSearchGates(input: unknown): Promise<{ gates: PublicScopeGates; updatedAt: string | null }> {
  const { gates } = sanitizeSearchGates(input)
  await new CronConfigRepository().setJson(SEARCH_GATES_CONFIG_KEY, gates, 'C 端公开搜索闸门配置（设置页 search-gates）')
  logInfo(`[ShareSearchGate] 闸门配置已更新: ${JSON.stringify(gates)}`)
  return readSearchGatesFromDb()
}

/** 写路径失效（闸门被直接改库时调用） */
export function invalidateSearchGatesCache(): void {
  cacheState.value = null
}
