/**
 * 扩展名 → textmate 语法语言（M2：TextView 着色的 grammar 选择）
 * 无映射的语言返回 null → 纯文本渲染（设计文档 §4 特性分支）
 */

const GRAMMAR_BY_EXT = new Map<string, string>([
  ['ts', 'typescript'],
  ['tsx', 'typescript'],
  ['mts', 'typescript'],
  ['cts', 'typescript'],
  ['js', 'javascript'],
  ['jsx', 'javascript'],
  ['mjs', 'javascript'],
  ['cjs', 'javascript'],
  ['json', 'json'],
  ['jsonc', 'json'],
  ['py', 'python'],
  ['pyw', 'python'],
  ['rs', 'rust'],
  ['css', 'css'],
  ['scss', 'css'],
  ['less', 'css'],
  ['html', 'html'],
  ['htm', 'html'],
  ['vue', 'html'],
  ['xml', 'html'],
  ['svg', 'html'],
  ['yml', 'yaml'],
  ['yaml', 'yaml'],
  ['sh', 'bash'],
  ['bash', 'bash'],
  ['zsh', 'bash'],
])

export function grammarLangForFile(name: string): string | null {
  const dot = name.lastIndexOf('.')
  if (dot <= 0 || dot === name.length - 1) return null
  return GRAMMAR_BY_EXT.get(name.slice(dot + 1).toLowerCase()) ?? null
}
