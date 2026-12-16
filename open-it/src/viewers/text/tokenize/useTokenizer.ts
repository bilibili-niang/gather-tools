/**
 * tokenize 组合层（运行时单例）：wasm 装载 + 语法切换 + 主题 CSS 注入
 *
 * 代码区主题走 ADR-012 双槽：深浅外壳各记忆一套，切换时 ensureThemeCss(id) 换肤
 */

import wasmUrl from 'vscode-oniguruma/release/onig.wasm?url'
import { TokenizerEngine } from './engine'
import { parseShikiTheme, themeToCss, type TokenTheme } from './theme'
import { loadCodeThemeJson, type CodeThemeId } from './themeRegistry'

let enginePromise: Promise<TokenizerEngine> | null = null
const themeCache = new Map<CodeThemeId, TokenTheme>()

export function getTokenizerEngine(): Promise<TokenizerEngine> {
  if (!enginePromise) {
    enginePromise = (async () => {
      const engine = new TokenizerEngine()
      await engine.init(await fetch(wasmUrl))
      return engine
    })()
  }
  return enginePromise
}

/** 按双槽 id 加载主题（同 id 缓存） */
export async function getCodeTheme(themeId: CodeThemeId): Promise<TokenTheme> {
  const hit = themeCache.get(themeId)
  if (hit) return hit
  const theme = parseShikiTheme((await loadCodeThemeJson(themeId)) as never)
  themeCache.set(themeId, theme)
  return theme
}

/** 注入/切换 token 颜色 class（id 固定，切换 = 替换 textContent，幂等） */
export async function ensureThemeCss(themeId: CodeThemeId): Promise<TokenTheme> {
  const theme = await getCodeTheme(themeId)
  let style = document.getElementById('oi-token-theme') as HTMLStyleElement | null
  if (!style) {
    style = document.createElement('style')
    style.id = 'oi-token-theme'
    document.head.appendChild(style)
  }
  style.textContent = themeToCss(theme)
  return theme
}
