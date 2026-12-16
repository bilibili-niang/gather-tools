/**
 * 非组件层翻译桥（.docs/11-25/admin多语言需求.md）
 *
 * useI18n() 需要组件实例上下文；Modal.confirm / 独立函数（commonDelete、
 * assertBatchLimit 等）是命令式代码拿不到——宿主 main.ts 在 app.use(i18n) 后
 * 注册翻译函数，此处直通 i18n.global.t。
 * 未注册时（单测/独立引用）回退调用方传入的中文缺省文案。
 */
type Translator = (key: string, params?: Record<string, unknown>) => string

let translator: Translator | null = null

/** 宿主注册（main.ts 调用一次，紧跟 app.use(i18n)） */
export const setAppTranslator = (t: Translator): void => {
  translator = t
}

/**
 * 命令式翻译：注册后走 i18n；未注册回退 fallback（中文原文）。
 *
 * 双调用形态（历史批次两种写法并存，必须同时兼容）：
 * - bridgeT(key, fallback, params?)  —— 带中文兜底，未注册时回退 fallback
 * - bridgeT(key, params?)            —— 无兜底，未注册时回退 key（vue-i18n 缺省语义）
 *
 * 注意：旧实现只认三参形态，二参调用时 params 会被误当 fallback 导致插值丢失；
 * 此处按第二参类型分流，既修类型也修运行时插值。
 */
export function bridgeT(key: string, params?: Record<string, unknown>): string
export function bridgeT(key: string, fallback: string, params?: Record<string, unknown>): string
export function bridgeT(key: string, fallbackOrParams?: string | Record<string, unknown>, maybeParams?: Record<string, unknown>): string {
  const isFallback = typeof fallbackOrParams === 'string'
  const fallback = isFallback ? (fallbackOrParams as string) : key
  const params = isFallback ? maybeParams : (fallbackOrParams as Record<string, unknown> | undefined)
  if (!translator) return fallback
  return translator(key, params)
}
