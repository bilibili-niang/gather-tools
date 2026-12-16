/**
 * cron_config 反代域名解析工厂（2026-10-27 抽离解耦批次 3）。
 *
 * 收敛 game/bangumi/googlebooks 三 provider 逐行近似的
 * `resolveHost + hostCache + CONFIG_CACHE_MS(5min)` 样板为单一实现：
 * cron_config `<key>.host`（反代）优先 → 官方域名兜底 → 5min 内存缓存。
 *
 * 不并入 proxySigner 的 secret 缓存（缓存值语义不同：host 字符串 vs 可空 secret，强行统一会扭曲）。
 */
import CronConfigRepository from '@/repository/CronConfigRepository'

const DEFAULT_CACHE_TTL_MS = 5 * 60 * 1000

export interface CronConfigHostOptions {
  /** cron_config KV 键（如 rawg_config） */
  configKey: string
  /** 无反代配置时的官方域名兜底 */
  fallbackHost: string
  /** 缓存窗口，缺省 5min */
  ttlMs?: number
  /** 同次配置读取的旁路回调（googlebooks 顺带缓存 apiKey，避免二次读库）；
   *  仅在配置读取成功时触发，读取异常不触发（调用方自行兜底） */
  onConfig?: (cfg: Record<string, any>) => void
}

export function makeCronConfigHost(options: CronConfigHostOptions) {
  const ttlMs = options.ttlMs ?? DEFAULT_CACHE_TTL_MS
  const configRepo = new CronConfigRepository()
  let cache: { value: string; at: number } | null = null
  const normalize = (host: string) => host.replace(/\/+$/, '')

  /** 解析上游域名：cron_config `<key>.host`（反代）优先，缺省官方域名，5min 缓存 */
  async function resolveHost(): Promise<string> {
    if (cache && Date.now() - cache.at < ttlMs) return cache.value
    try {
      const cfg = await configRepo.getJson<Record<string, any>>(options.configKey, {})
      options.onConfig?.(cfg ?? {})
      if (cfg?.host) {
        cache = { value: normalize(cfg.host), at: Date.now() }
        return cache.value
      }
    } catch {
      // 配置读失败按官方域名兜底，不让元数据查询被配置问题拖死
    }
    cache = { value: options.fallbackHost, at: Date.now() }
    return options.fallbackHost
  }

  /** 写入反代域名（供后续管理端配置接口调用；进程内立即生效） */
  function setHostCache(host: string): void {
    cache = { value: normalize(host), at: Date.now() }
  }

  return { resolveHost, setHostCache }
}
