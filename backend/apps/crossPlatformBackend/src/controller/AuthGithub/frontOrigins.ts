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

/** GitHub OAuth 回调可接受的生产后端/前端代理域。旧 api 域隧道已废弃，不再作为兜底。 */
export const KNOWN_CALLBACK_ORIGINS: ReadonlySet<string> = new Set([
  'https://www.fight4beauty.com',
  'https://zandian.fight4beauty.com',
  'https://play.fight4beauty.com',
])

/** 本地开发回环地址。仅允许在开发链路生成本地回调，生产白名单不放宽。 */
const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1'])
const WEB_PROTOCOLS = new Set(['http:', 'https:'])

/** 仅用于白名单校验的最小配置形状（避免 controller 全量配置类型依赖） */
export interface FrontOriginConf {
  frontendBase: string
  callbackBase?: string
}

/** 判断 URL 是否为本机回环开发地址（localhost / 127.0.0.1，http/https）。 */
export function isLocalOriginUrl(input: string | URL): boolean {
  try {
    const url = typeof input === 'string' ? new URL(input) : input
    return WEB_PROTOCOLS.has(url.protocol) && LOCAL_HOSTNAMES.has(url.hostname)
  } catch {
    return false
  }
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
    const isAllowed = KNOWN_FRONT_ORIGINS.has(origin) || origin === baseOrigin || isLocalOriginUrl(url)
    return isAllowed ? url.href : undefined
  } catch {
    return undefined
  }
}

/** 解析配置中的回调域。生产域始终放行；本地域只有显式 `allowLocal` 时放行。 */
export function resolveCallbackOrigin(
  raw?: string,
  options: { allowLocal?: boolean } = {},
): string | undefined {
  if (!raw) return undefined
  try {
    const url = new URL(raw)
    if (KNOWN_CALLBACK_ORIGINS.has(url.origin)) return url.origin
    if (options.allowLocal && isLocalOriginUrl(url)) return url.origin
  } catch {
    return undefined
  }
  return undefined
}

/** 校验保存配置的前端基址：必须是合法 http(s) 地址；本地回环仅在 `allowLocal` 时放行。 */
export function isValidFrontendBase(raw: unknown, options: { allowLocal?: boolean } = {}): raw is string {
  if (typeof raw !== 'string' || !raw.trim()) return false
  try {
    const url = new URL(raw.trim())
    if (!WEB_PROTOCOLS.has(url.protocol)) return false
    if (isLocalOriginUrl(url)) return !!options.allowLocal
    return url.hostname.includes('.')
  } catch {
    return false
  }
}

/**
 * 生成 GitHub OAuth 回调地址。优先复用白名单内的发起前端域（经同源代理回到后端），
 * 本地开发域同域回调；未知来源回落配置 callbackBase，再兜底 play 直连域。
 */
export function resolveCallbackUrl(conf: FrontOriginConf, front?: unknown): string {
  const resolvedFront = resolveFrontOrigin(conf, front)
  if (resolvedFront) {
    const frontUrl = new URL(resolvedFront)
    if (KNOWN_CALLBACK_ORIGINS.has(frontUrl.origin) || isLocalOriginUrl(frontUrl)) {
      return `${frontUrl.origin}/api/auth/github/callback`
    }
  }
  const configured = resolveCallbackOrigin(conf.callbackBase)
  return `${configured || 'https://play.fight4beauty.com'}/api/auth/github/callback`
}
