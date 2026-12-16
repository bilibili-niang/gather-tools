/**
 * i18n 实例装配(admin 应用运行时多语言,需求 .docs/11-25/admin多语言需求.md)
 *
 * - vue-i18n@9 组合式(legacy:false),TSX 下 useI18n 使用
 * - zh-CN 消息 eager 打包(默认语言,SSG/首屏零闪烁);en-US/ja-JP 动态 import 按需加载
 * - 消息按域拆分 JSON(common/menu/shareAdmin/sharePublic/...),切语言整包切换
 * - 与 @pkg/core 共享同一实例:core 组件内 useI18n 直接可用(app.use(i18n) 全局注册)
 */
import { createI18n } from 'vue-i18n'
import { localeFromPath } from './localeUrl'
import zhCNCommon from './zh-CN/common.json'
import zhCNMenu from './zh-CN/menu.json'
import zhCNCore from './zh-CN/core.json'
import zhCNPerm from './zh-CN/perm.json'
import zhCNShareAdmin from './zh-CN/shareAdmin.json'
import zhCNDict from './zh-CN/dict.json'
import zhCNSharePublic from './zh-CN/sharePublic.json'
import zhCNWeather from './zh-CN/weather.json'
import zhCNMarket from './zh-CN/market.json'
import zhCNSetting from './zh-CN/setting.json'
import zhCNWorkflow from './zh-CN/workflow.json'
import zhCNAuth from './zh-CN/auth.json'
import zhCNTools from './zh-CN/tools.json'
import zhCNApi from './zh-CN/api.json'
import zhCNBlog from './zh-CN/blog.json'
import zhCNCar3d from './zh-CN/car3d.json'
import zhCNQuiz from './zh-CN/quiz.json'
import zhCNHoliday from './zh-CN/holiday.json'
import zhCNActiveUser from './zh-CN/activeUser.json'

export type AppLocale = 'zh-CN' | 'en-US' | 'ja-JP'

export const LOCALE_STORAGE_KEY = 'locale'
export const DEFAULT_LOCALE: AppLocale = 'zh-CN'
export const SUPPORTED_LOCALES: AppLocale[] = ['zh-CN', 'en-US', 'ja-JP']

/**
 * 每语言的消息域文件清单(common/menu/core/...):新增域时在此登记 import
 * (静态可分析,避免 Vite 动态模板 import 打不进产物)
 */
const zhCNMessages = { ...zhCNCommon, ...zhCNMenu, ...zhCNCore, ...zhCNPerm, ...zhCNShareAdmin, ...zhCNDict, ...zhCNSharePublic, ...zhCNWeather, ...zhCNMarket, ...zhCNSetting, ...zhCNWorkflow, ...zhCNAuth, ...zhCNTools, ...zhCNApi, ...zhCNBlog, ...zhCNCar3d, ...zhCNQuiz, ...zhCNHoliday, ...zhCNActiveUser }
type LocaleBundle = () => Promise<Record<string, any>>
const mergeBundles = (mods: any[]): Record<string, any> =>
  Object.assign({}, ...mods.map((m) => m?.default ?? m))

const lazyMessages: Record<Exclude<AppLocale, 'zh-CN'>, LocaleBundle> = {
  'en-US': () =>
    Promise.all([import('./en-US/common.json'), import('./en-US/menu.json'), import('./en-US/core.json'), import('./en-US/perm.json'), import('./en-US/shareAdmin.json'), import('./en-US/dict.json'), import('./en-US/sharePublic.json'), import('./en-US/weather.json'), import('./en-US/market.json'), import('./en-US/setting.json'), import('./en-US/workflow.json'), import('./en-US/auth.json'), import('./en-US/tools.json'), import('./en-US/api.json'), import('./en-US/blog.json'), import('./en-US/car3d.json'), import('./en-US/quiz.json'), import('./en-US/holiday.json'), import('./en-US/activeUser.json')]).then(mergeBundles),
  'ja-JP': () =>
    Promise.all([import('./ja-JP/common.json'), import('./ja-JP/menu.json'), import('./ja-JP/core.json'), import('./ja-JP/perm.json'), import('./ja-JP/shareAdmin.json'), import('./ja-JP/dict.json'), import('./ja-JP/sharePublic.json'), import('./ja-JP/weather.json'), import('./ja-JP/market.json'), import('./ja-JP/setting.json'), import('./ja-JP/workflow.json'), import('./ja-JP/auth.json'), import('./ja-JP/tools.json'), import('./ja-JP/api.json'), import('./ja-JP/blog.json'), import('./ja-JP/car3d.json'), import('./ja-JP/quiz.json'), import('./ja-JP/holiday.json'), import('./ja-JP/activeUser.json')]).then(mergeBundles),
}

/** 已加载 locale 缓存(避免重复动态 import) */
const loaded = new Set<AppLocale>(['zh-CN'])

/**
 * 应用级 i18n 单例(模块级创建:main.ts app.use(i18n) 前 detectLocale 已可用)
 * 
 * 同一实例供宿主与 @pkg/core 共享(D5)
 */
export const i18n = createAppI18n(detectLocale())

/**
 * 语言检测链:URL 前缀(/en/ /ja/) → localStorage → navigator.languages → 默认 zh-CN
 *
 * URL 前缀优先级最高(P5 SEO D4):带前缀的外链/hreflang 落地页必须与 URL 语言一致,
 * 不能被本地旧偏好覆盖;无前缀路径保持原链路,保护既有中文 SEO 资产与书签。
 */
export function detectLocale(): AppLocale {
  if (typeof window === 'undefined') return DEFAULT_LOCALE
  const fromUrl = localeFromPath(window.location.pathname, import.meta.env.VITE_APP_PUBLIC_BASE)
  if (fromUrl) return fromUrl
  const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY) as AppLocale | null
  if (saved && SUPPORTED_LOCALES.includes(saved)) return saved
  const nav = (navigator.languages ?? [navigator.language]).find((l) =>
    SUPPORTED_LOCALES.some((s) => l.toLowerCase().startsWith(s.slice(0, 2)))
  )
  if (nav) return (SUPPORTED_LOCALES.find((s) => nav.toLowerCase().startsWith(s.slice(0, 2))) ?? DEFAULT_LOCALE)
  return DEFAULT_LOCALE
}

/**
 * 创建 i18n 实例(zh-CN 消息随包;en/ja 由 ensureLocaleMessages 首次动态载入)
 */
export function createAppI18n(initialLocale: AppLocale) {
  return createI18n({
    legacy: false,
    locale: initialLocale,
    fallbackLocale: 'zh-CN',
    messages: { 'zh-CN': zhCNMessages },
    missingWarn: false,
    fallbackWarn: false,
  })
}

/**
 * 异步装载某 locale 的消息(已缓存则空操作);返回装载后的 locale
 */
export async function ensureLocaleMessages(i18n: ReturnType<typeof createAppI18n>, locale: AppLocale): Promise<void> {
  if (loaded.has(locale)) return
  if (locale === 'zh-CN') return
  const mod = await lazyMessages[locale]()
  // json 模块默认导出
  const messages = (mod as any).default ?? mod
  i18n.global.setLocaleMessage(locale, messages)
  loaded.add(locale)
}
