/**
 * Shiki 主题 → token 颜色映射（ADR-008：主题只作用于代码区）
 *
 * 匹配规则为 VS Code 主题语义的简化版：
 * - token scope（vscode-textmate 输出从具体到父级排列）逐级截断查表
 * - 主题 selector 是 token scope 的点分前缀（selector "string" 匹配 "string.quoted.double"）
 * - 无命中回落默认前景色
 */

export interface TokenColorRule {
  /** 主题 selector（可能逗号多选） */
  selector: string
  color: string
}

export interface TokenTheme {
  name: string
  type: string
  background: string
  foreground: string
  rules: TokenColorRule[]
}

interface ShikiThemeJson {
  name?: string
  type?: string
  colors?: Record<string, string>
  tokenColors?: { scope?: string | string[]; settings?: { foreground?: string } }[]
}

/** 展开主题 selector（逗号分隔 → 多条规则），空 scope 视为全局默认 */
export function parseShikiTheme(json: ShikiThemeJson): TokenTheme {
  const rules: TokenColorRule[] = []
  for (const tc of json.tokenColors ?? []) {
    const color = tc.settings?.foreground
    if (!color) continue
    const scopes = tc.scope === undefined ? [''] : Array.isArray(tc.scope) ? tc.scope : [tc.scope]
    for (const raw of scopes) {
      for (const selector of raw.split(',')) {
        const s = selector.trim()
        if (s) rules.push({ selector: s, color })
      }
    }
  }
  return {
    name: json.name ?? 'unknown',
    type: json.type ?? 'dark',
    background: json.colors?.['editor.background'] ?? '#1e1e1e',
    foreground: json.colors?.['editor.foreground'] ?? '#d4d4d4',
    rules,
  }
}

/** 单个 scope 逐级截断（"a.b.c" → ["a.b.c", "a.b", "a"]） */
export function scopeAncestors(scope: string): string[] {
  const out: string[] = []
  let s = scope
  out.push(s)
  while (s.includes('.')) {
    s = s.slice(0, s.lastIndexOf('.'))
    out.push(s)
  }
  return out
}

/**
 * token 着色查找：token.scopes 从最具体到最父级，
 * 每个 scope 逐级截断后查规则表（主题 selector 匹配 scope 的点分前缀）
 */
export function colorForScope(theme: TokenTheme, scopes: string[]): string | null {
  const map = new Map<string, string>()
  // 后写胜出：VS Code 语义中后定义的规则优先级更高
  for (const r of theme.rules) map.set(r.selector, r.color)
  for (const scope of scopes) {
    for (const key of scopeAncestors(scope)) {
      const hit = map.get(key)
      if (hit) return hit
    }
  }
  return null
}

/** 色值 → 稳定 CSS class id（同色同 id，动态样式表注入用，禁行内样式的替代） */
export function colorClassId(color: string): string {
  let h = 5381
  for (let i = 0; i < color.length; i += 1) {
    h = ((h << 5) + h + color.charCodeAt(i)) | 0
  }
  return `tok-${(h >>> 0).toString(36)}`
}

/** 主题 → CSS 规则文本（含代码区底色/默认前景 + 每个规则色的 class） */
export function themeToCss(theme: TokenTheme): string {
  const lines = [`.code-theme { background: ${theme.background}; color: ${theme.foreground}; }`]
  const seen = new Set<string>()
  for (const rule of theme.rules) {
    const cls = colorClassId(rule.color)
    if (seen.has(cls)) continue
    seen.add(cls)
    lines.push(`.code-theme .${cls} { color: ${rule.color}; }`)
  }
  return lines.join('\n')
}
