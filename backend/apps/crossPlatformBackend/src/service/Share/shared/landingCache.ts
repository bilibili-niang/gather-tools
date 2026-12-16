/**
 * landingSummary 物化快照缺失时的进程内 SWR 兜底缓存（2026-12-03）
 *
 * 背景：landingSummary 2026-11-20 起只读 cron_config 的 landing_summary_snapshot，
 * 快照由 dataClean 定时任务刷新。但生产 dataClean 走「工作流 1:1 复刻」版（内置版已停用），
 * 该工作流漏了刷新快照节点 → 快照恒缺失 → 每次 /api/share/platforms 都现场跑
 * countPlatformGroups 全表统计（生产实测 ~8s）。
 *
 * 本模块提供快照读不到时的兜底：TTL 内直返、过期后台重算先返旧值、冷启动并发去重。
 * 与 worksCache.ts 同款 SWR 语义，但独立于 works 状态（失效口径不同：landing 数字允许分钟级延迟，
 * 不挂写路径失效）。纯逻辑、时钟可注入，便于单测（零 DB/网络）。
 */

export interface LandingPayload {
  /** stats 与 /api/share/stats 同构（2026-12-03）：platformCount 随同一次 shareRepo.stats() 落进快照，
   *  stats 接口直接复用，不再单独跑三发 COUNT。landing-summary 出参会剥离该字段保持 API 契约。 */
  stats: { totalShares: number; platformCount: number; movieCount: number }
  platforms: Array<{ platform: string; count: number }>
}

export interface LandingCacheClock {
  now: () => number
}

/**
 * 解析 cron_config 里的 landing_summary_snapshot（2026-12-03）。
 * CronConfigRepository.getJson 已做过 JSON.parse，历史实现又 parse 了一次，
 * 导致快照永远读不出来、每次都回落现场计算——这里兼容「已解析对象」与「JSON 字符串」两种形态，
 * 并顺带校验新 schema（platformCount 缺失即判旧快照，交由 SWR 重算写回）。
 */
export function parseLandingSnapshot(raw: unknown): LandingPayload | null {
  if (!raw) return null
  let parsed: unknown = raw
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed)
    } catch {
      return null
    }
  }
  if (!parsed || typeof parsed !== 'object') return null
  const candidate = parsed as Partial<LandingPayload>
  if (!candidate.stats || !Array.isArray(candidate.platforms)) return null
  const { totalShares, platformCount, movieCount } = candidate.stats
  if (![totalShares, platformCount, movieCount].every((v) => typeof v === 'number' && Number.isFinite(v))) return null
  if (!candidate.platforms.every((p) => p && typeof p.platform === 'string' && typeof p.count === 'number' && Number.isFinite(p.count))) return null
  return candidate as LandingPayload
}

interface Entry {
  data: LandingPayload
  at: number
  /** 后台刷新 in-flight：并发请求共享，避免 N 个请求各跑一次慢查询 */
  refreshing: Promise<void> | null
}

export interface LandingCache {
  /** 命中（含 stale）返回数据；冷启动失败则抛错给调用方 */
  getOrCompute(compute: () => Promise<LandingPayload>): Promise<LandingPayload>
  /** 标记过期：旧值继续服务，下次 getOrCompute 拉起后台重算 */
  invalidate(): void
  /** 当前缓存条目（诊断用；null = 冷启动） */
  peek(): Entry | null
}

const realClock: LandingCacheClock = { now: () => Date.now() }

export function createLandingCache(clock: LandingCacheClock = realClock, ttlMs: number = 5 * 60 * 1000): LandingCache {
  let entry: Entry | null = null
  /** 冷启动并发去重：首个请求建 Promise，其余请求 await 同一个 */
  let coldFlight: Promise<LandingPayload> | null = null

  const refresh = (compute: () => Promise<LandingPayload>): void => {
    if (!entry || entry.refreshing) return
    // 刷新期间旧值继续服役；成功换缓存，失败清 refreshing 让下个请求重试
    entry.refreshing = compute()
      .then((data) => { entry = { data, at: clock.now(), refreshing: null } })
      .catch(() => { if (entry) entry.refreshing = null })
  }

  return {
    getOrCompute(compute) {
      // 冷启动并发：共享同一次计算，避免 N 个请求各自触发全表扫描
      if (!entry && coldFlight) return coldFlight
      if (!entry) {
        const flight = compute().then((data) => {
          entry = { data, at: clock.now(), refreshing: null }
          coldFlight = null
          return data
        }).catch((e) => {
          coldFlight = null
          throw e
        })
        coldFlight = flight
        return flight
      }

      // TTL 过期：先返旧值，后台重算（刷新期间用户请求零等待）
      if (clock.now() - entry.at >= ttlMs && !entry.refreshing) refresh(compute)
      return Promise.resolve(entry.data)
    },
    invalidate() {
      // 用 -Infinity 而非 0：fakeClock/epoch 起点附近 now()-0 可能小于 TTL 导致失效不生效
      if (entry) entry.at = Number.NEGATIVE_INFINITY
    },
    peek() {
      return entry
    }
  }
}
