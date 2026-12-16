/**
 * 首页影片聚合 SWR 缓存共享状态（listItems 读路径，2026-10-04 上线时是 ShareService 私有字段；
 * 2026-10-11 下沉本模块：写路径失效（删条目/边、资源下架/软删/硬删）需要 ShareItemService 触达，
 * 直接互引会 service↔service 循环依赖，故状态与失效入口统一放 shared，ShareService 注册重建钩子。
 */

export interface WorksAggregateRow {
  /** 作品身份 id（share_work.id，不可变；2026-12-10 起 URL 用此） */
  workId: string
  workKey: string
  /** 作品表标题（后台可编辑；非空时优先于代表条目标题展示。2026-12-10 作品管理页） */
  workTitle?: string | null
  items: any[]
  rep: any
  hot: number
  latestCreatedAt: string | Date | null
  /** 成员资源行（findWorkShareRows 轻投影，去重后；构建期一次批查并入） */
  members: Array<Record<string, any>>
}

export interface WorksCacheEntry {
  works: WorksAggregateRow[]
  at: number
  refreshing: Promise<void> | null
}

export const worksCacheState: {
  /** TTL 内直返的缓存值；null = 冷启动（getWorksAggregate 走 building 共享构建） */
  cache: WorksCacheEntry | null
  /** 冷启动构建去重：并发请求共享同一次构建（否则 N 个请求各自拉 15k 条目打死 DB） */
  building: Promise<WorksAggregateRow[]> | null
} = { cache: null, building: null }

let rebuild: (() => void) | null = null

/** ShareService 单例创建后注册重算入口（本模块不反向依赖任何 service） */
export function registerWorksRebuild(fn: () => void): void {
  rebuild = fn
}

/**
 * 写路径失效首页影片聚合：标记过期并触发后台重算——旧值仍服务至新值就绪（读路径零阻塞，
 * 首访者拿旧值的窗口从「TTL 5 分钟+惰性」压缩到一次重算时长）。
 * 调用点=删除/隐藏/移动类写操作（deleteItem/removeEdge/mergeItem/资源上下架/软删/硬删等）；
 * 新增/富化类（upsert/adoptExternalMatch）不挂——它们不会产生「列表有卡点开 404」的死卡。
 * 边界：失效发生在后台重算进行中时，本次标记会被重算完成回调以新 at 覆盖，该删除最迟
 * TTL 5 分钟后由自然过期收敛（SWR 兜底），不做链式补标。
 */
export function invalidateWorksCache(): void {
  if (worksCacheState.cache) worksCacheState.cache.at = 0
  versionsCacheState.map.clear()
  rebuild?.()
}

/**
 * 条目版本列表读缓存（itemVersionsByScope，2026-10-11）：作品页此前每次实时聚合
 * （键解析 + 边/资源批查共 4~5 次库往返），热访问 200~600ms 全花在远程库往返上，
 * 与首页 SWR 缓存形成体感差。TTL 内直返；失效与首页聚合同源——invalidateWorksCache
 * 一并清空，18 个删除/摘边/上下架写路径自动继承。
 * 口径边界（与首页缓存一致，TTL 兜底）：链接复检的 linkStatus、文件树刷新后的
 * fileCount/totalSize、浏览计数在 TTL 内可能显示旧值。
 */
export interface VersionsCacheEntry {
  data: unknown
  at: number
}

const VERSIONS_TTL_MS = 60_000
const VERSIONS_CACHE_MAX = 300

export const versionsCacheState: { map: Map<string, VersionsCacheEntry> } = {
  map: new Map(),
}

/** 命中返回缓存条目，未命中/过期返回 null（过期即清除） */
export function getVersionsCache(key: string): VersionsCacheEntry | null {
  const entry = versionsCacheState.map.get(key)
  if (!entry) return null
  if (Date.now() - entry.at > VERSIONS_TTL_MS) {
    versionsCacheState.map.delete(key)
    return null
  }
  return entry
}

/** 写入版本缓存；容量上限 FIFO 淘汰（按浏览足迹增长，300 部作品封顶） */
export function setVersionsCache(key: string, data: unknown): void {
  if (!versionsCacheState.map.has(key) && versionsCacheState.map.size >= VERSIONS_CACHE_MAX) {
    const oldest = versionsCacheState.map.keys().next().value
    if (oldest !== undefined) versionsCacheState.map.delete(oldest)
  }
  versionsCacheState.map.set(key, { data, at: Date.now() })
}
