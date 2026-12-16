/**
 * 语言切换 composable(需求 .docs/11-25/admin多语言需求.md D1/D2)
 *
 * 联动一次到位:setLocale 同步 ① i18n locale ② antd ConfigProvider(经 @pkg/core 的
 * appLocale 单例,BaseApp 读值) ③ dayjs 全局 locale ④ <html lang> ⑤ localStorage。
 * 初始化:initLocale 在 main.ts 挂载前调用——检测链(存储 → navigator → zh-CN)
 * 已在 createAppI18n 时用过一次,这里只补副作用;en/ja 首屏消息异步装载。
 */
import { computed } from 'vue'
import dayjs from 'dayjs'
import { appLocale, toAntdLocale } from '@pkg/core'
import {
  DEFAULT_LOCALE,
  LOCALE_STORAGE_KEY,
  SUPPORTED_LOCALES,
  detectLocale,
  ensureLocaleMessages,
  i18n,
  type AppLocale,
} from '@/locales'

/** i18n locale → dayjs 全局 locale */
const DAYJS_LOCALE: Record<AppLocale, string> = {
  'zh-CN': 'zh-cn',
  'en-US': 'en',
  'ja-JP': 'ja',
}

/** 副作用同步(纯设置,不装载消息):html lang + dayjs + antd 单例 + 持久化 */
const applyLocaleSideEffects = (locale: AppLocale, persist: boolean): void => {
  document.documentElement.lang = locale
  dayjs.locale(DAYJS_LOCALE[locale])
  appLocale.value = toAntdLocale(locale)
  if (persist) window.localStorage.setItem(LOCALE_STORAGE_KEY, locale)
}

/**
 * main.ts 挂载前调用:检测语言 → 同步副作用 → en/ja 异步装载消息后落地 locale
 * (zh-CN 消息 eager,默认语言零闪烁;非默认语言首屏短暂 fallback 中文可接受)
 */
export function initLocale(): void {
  const locale = detectLocale()
  applyLocaleSideEffects(locale, true)
  if (locale !== DEFAULT_LOCALE) {
    void ensureLocaleMessages(i18n, locale).then(() => {
      // 装载完成后一次性切 locale,减少逐 key 翻译抖动
      i18n.global.locale.value = locale as 'zh-CN'
    })
  }
}

/**
 * 页面内语言读写(响应式):const { locale, setLocale, t } = useLocale()
 */
export function useLocale() {
  const locale = computed({
    get: () => i18n.global.locale.value as AppLocale,
    set: (next: AppLocale) => {
      void setLocale(next)
    },
  })

  const setLocale = async (next: AppLocale): Promise<void> => {
    if (!SUPPORTED_LOCALES.includes(next)) return
    if (next === (i18n.global.locale.value as AppLocale)) return
    await ensureLocaleMessages(i18n, next)
    i18n.global.locale.value = next as 'zh-CN'
    applyLocaleSideEffects(next, true)
  }

  return {
    locale,
    setLocale,
    /** i18n 翻译函数(需在 setup 内使用 useI18n 获得响应式;非组件上下文用此直取) */
    t: i18n.global.t,
  }
}
