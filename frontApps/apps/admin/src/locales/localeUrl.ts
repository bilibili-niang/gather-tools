/**
 * 语言前缀 URL 工具（P5 SEO，D4 决策：/en/ /ja/ 前缀，无前缀 = zh-CN）
 *
 * - 与 vue-router 的可选段 `:localePrefix(en|ja)?` 同口径：一条路由同时匹配
 *   /landing、/en/landing、/ja/landing，避免复制整棵路由树。
 * - 本模块只做纯字符串映射，不依赖 router/i18n 实例，可在 locales/index.ts
 *   的 detectLocale 与路由守卫中双向复用（无循环依赖）。
 */
import type { AppLocale } from './index'

/** 语言 → URL 前缀（zh-CN 无前缀，保护既有中文 SEO 资产与外链） */
export const LOCALE_PATH_PREFIX: Record<AppLocale, string> = {
  'zh-CN': '',
  'en-US': 'en',
  'ja-JP': 'ja'
}

/** URL 前缀 → 语言（与路由正则 (en|ja) 一致） */
export const PATH_PREFIX_LOCALE: Record<string, AppLocale> = {
  en: 'en-US',
  ja: 'ja-JP'
}

/** 语言 → hreflang 值（BCP 47，与 Google 建议一致） */
export const HREFLANG_LOCALE: Record<AppLocale, string> = {
  'zh-CN': 'zh-CN',
  'en-US': 'en-US',
  'ja-JP': 'ja-JP'
}

/** 语言 → og:locale（下划线格式，Open Graph 规范） */
export const OG_LOCALE: Record<AppLocale, string> = {
  'zh-CN': 'zh_CN',
  'en-US': 'en_US',
  'ja-JP': 'ja_JP'
}

/** 多语 alternates 输出顺序（zh 优先） */
export const SEO_LOCALES: AppLocale[] = ['zh-CN', 'en-US', 'ja-JP']

const PREFIX_RE = /^\/(en|ja)(?=\/|$)/
const ABSOLUTE_URL_RE = /^[a-z][a-z0-9+.-]*:/i

/**
 * 从 URL path 解析语言；无前缀返回 null（继续走 localStorage → navigator 检测链）。
 *
 * `base` 用于剥离 Vite 部署前缀（生产 '/'、dev '/pkg-admin/'）：
 * - vue-router 的 route.path 已去 base，调用方不传即可；
 * - window.location.pathname 含 base，detectLocale 必须显式传入。
 */
export function localeFromPath(path: string, base = ''): AppLocale | null {
  const basePath = String(base || '').replace(/\/+$/, '')
  let normalized = path || ''
  if (basePath && (normalized === basePath || normalized.startsWith(`${basePath}/`))) {
    normalized = normalized.slice(basePath.length) || '/'
  }
  const match = normalized.match(PREFIX_RE)
  return match ? PATH_PREFIX_LOCALE[match[1]] : null
}

/** 剥掉语言前缀，得到路由/菜单/i18n key 使用的规范路径 */
export function stripLocalePrefix(path: string): string {
  const stripped = (path || '').replace(PREFIX_RE, '')
  return stripped || '/'
}

/** 给规范路径加目标语言前缀（绝对路径原样返回；zh-CN 返回无前缀路径） */
export function withLocalePrefix(path: string, locale: AppLocale): string {
  if (!path || ABSOLUTE_URL_RE.test(path)) return path
  const canonical = stripLocalePrefix(path)
  const prefix = LOCALE_PATH_PREFIX[locale]
  return prefix ? `/${prefix}${canonical === '/' ? '' : canonical}` : canonical
}

/** 构造三语 hreflang alternates（zh 无前缀，en/ja 带前缀；保留目录与 query） */
export function localeAlternates(path: string): Array<{ hreflang: string; href: string }> {
  if (typeof window === 'undefined') return []
  const canonical = stripLocalePrefix(path)
  return SEO_LOCALES.map((locale) => ({
    hreflang: HREFLANG_LOCALE[locale],
    href: `${window.location.origin}${withLocalePrefix(canonical, locale)}`
  }))
}
