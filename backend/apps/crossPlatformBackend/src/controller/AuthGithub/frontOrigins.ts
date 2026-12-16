/**
 * GitHub OAuth front 参数回跳白名单（2026-12-03 从 AuthGithub/index.ts 抽出）
 *
 * 背景：front 是前端发起授权时显式带的 origin，后端白名单校验后随 state 落库、
 * callback 再 302 回该 origin。此前白名单只认 cron_config 的 frontendBase 单一域，
 * 生产 frontendBase 指向旧域 zandian 时，从 www 主站发起的 front=www 被拒 →
 * 回调被甩到 zandian → 用户在 www 上看到「登录没反应/报错」（2026-12-03 实测）。
 *
 * 根治：白名单 = 已知生产域 ∪ frontendBase 的 origin ∪ 本地开发域。
 * 切 frontendBase 只改变「无 front 时的兜底落点」，不再连带收紧发起域白名单。
 */

/** 已知生产前端域：与 frontendBase 解耦，切主域时无需再改代码白名单。
 *  新增生产域时在此登记即可（仍是白名单，不放行任意外部 origin）。 */
export const KNOWN_FRONT_ORIGINS: ReadonlySet<string> = new Set([
  'https://www.fight4beauty.com',
  'https://zandian.fight4beauty.com',
])

/** 仅用于白名单校验的最小配置形状（避免 controller 全量配置类型依赖） */
export interface FrontOriginConf {
  frontendBase: string
}

/**
 * 校验 front 并回跳：白名单通过后返回完整 URL（含 pathname）。
 * - 已知生产域 / frontendBase 同源 / 本地 localhost|127.0.0.1 → 放行
 * - 其余（含任意外部 origin、非法 URL）→ undefined（callback 回落 frontendBase）
 * 放行 URL 而非裸 origin：绑定场景要落回发起页（/setting/profile）原地弹提示。
 */
export function resolveFrontOrigin(conf: FrontOriginConf, front?: unknown): string | undefined {
  if (typeof front !== 'string' || !front) return undefined
  try {
    const url = new URL(front)
    const origin = url.origin
    const baseOrigin = conf.frontendBase ? new URL(conf.frontendBase).origin : ''
    if (KNOWN_FRONT_ORIGINS.has(origin) || origin === baseOrigin || url.hostname === 'localhost' || url.hostname === '127.0.0.1') return url.href
  } catch {
    return undefined
  }
  return undefined
}
