/**
 * textmate 引擎封装（M2）：增量逐行 tokenize + ruleStack 检查点续跑（设计文档 §4）
 *
 * 环境无关设计：
 * - 文本获取通过 `fetchText` 注入（运行时接 bridge.readLines，测试注入本地数组）
 * - oniguruma wasm 由 `init(wasm)` 显式装载（worker 传 Response，测试传 Buffer）
 * - 无语法包语言 → setGrammar 返回 false，调用方走纯文本渲染（设计文档 §4 特性分支）
 *
 * 实施偏移记录：设计文档将 tokenize 放 Web Worker；M2 骨架先在主线程跑
 * （一屏 60 行 tokenize <2ms，VS Code 本尊同策略），profiling 证明需要后再 Worker 化，
 * 本模块接口已隔离，迁移成本低。
 */

import { Registry, type IGrammar, type StateStack } from 'vscode-textmate'
import { loadWASM, createOnigScanner, createOnigString } from 'vscode-oniguruma'
import { RuleStackCache } from './ruleStackCache'

/** 跳转预热的最大回溯行数（超出则放弃精确着色，从初始栈跑可见区） */
export const WARM_MAX_LINES = 1000

/** 内置语法包映射（动态 import 必须可静态分析，禁止变量路径） */
const GRAMMAR_LOADERS: Record<string, () => Promise<{ default: unknown[] }>> = {
  typescript: () => import('@shikijs/langs/typescript'),
  javascript: () => import('@shikijs/langs/javascript'),
  json: () => import('@shikijs/langs/json'),
  python: () => import('@shikijs/langs/python'),
  rust: () => import('@shikijs/langs/rust'),
  markdown: () => import('@shikijs/langs/markdown'),
  css: () => import('@shikijs/langs/css'),
  html: () => import('@shikijs/langs/html'),
  yaml: () => import('@shikijs/langs/yaml'),
  bash: () => import('@shikijs/langs/bash'),
}

export const GRAMMAR_LANGS = Object.keys(GRAMMAR_LOADERS)

/** 语言名 → scopeName（loadGrammar 按 scope 取语法） */
export function scopeForLang(lang: string): string | null {
  switch (lang) {
    case 'typescript':
      return 'source.ts'
    case 'javascript':
      return 'source.js'
    case 'json':
      return 'source.json'
    case 'python':
      return 'source.python'
    case 'rust':
      return 'source.rust'
    case 'markdown':
      return 'text.html.markdown'
    case 'css':
      return 'source.css'
    case 'html':
      return 'text.html.basic'
    case 'yaml':
      return 'source.yaml'
    case 'bash':
      return 'source.shell'
    default:
      return null
  }
}

export interface TokenSpan {
  start: number
  end: number
  /** vscode-textmate 的 scopes：从最具体到父级 */
  scopes: string[]
}

export interface TokenLine {
  lineNo: number
  tokens: TokenSpan[]
}

type TextFetcher = (start: number, count: number) => Promise<string[]>
type GrammarJson = { scopeName: string; [key: string]: unknown }

export class TokenizerEngine {
  private registry: Registry
  private grammar: IGrammar | null = null
  private cache = new RuleStackCache()
  private grammarsByScope = new Map<string, GrammarJson>()

  constructor() {
    this.registry = new Registry({
      onigLib: Promise.resolve({ createOnigScanner, createOnigString }),
      loadGrammar: async (scopeName: string) => this.grammarsByScope.get(scopeName) ?? null,
    })
  }

  /** 装载 oniguruma wasm（首次打开文本时调用一次） */
  async init(wasm: ArrayBuffer | Response): Promise<void> {
    await loadWASM(wasm)
  }

  /** 切换语法；返回 false = 无该语言语法包（调用方走纯文本） */
  async setGrammar(lang: string): Promise<boolean> {
    const loader = GRAMMAR_LOADERS[lang]
    const scope = scopeForLang(lang)
    if (!loader || !scope) {
      this.grammar = null
      return false
    }
    const registrations = (await loader()).default as GrammarJson[]
    this.grammarsByScope.clear()
    for (const g of registrations) {
      if (g && typeof g.scopeName === 'string') this.grammarsByScope.set(g.scopeName, g)
    }
    this.grammar = await this.registry.loadGrammar(scope)
    this.cache.clear()
    return this.grammar !== null
  }

  /**
   * tokenize [start, start+texts.length)：
   * - 顺序滚动：命中上一行末态直接续
   * - 跳转：从最近检查点经 fetchText 取前置文本预热（上限 WARM_MAX_LINES）
   * - 无检查点且超上限：初始栈直跑（块注释内着色可能偏差，M2.5 序列化栈优化）
   */
  async tokenizeRange(start: number, texts: string[], fetchText: TextFetcher): Promise<TokenLine[]> {
    if (!this.grammar) return []
    let stack: StateStack | null = null
    if (start > 0 && this.cache.lineEndOf(start - 1) === undefined) {
      // 跳转：需要预热
      const cp = this.cache.nearestCheckpointBefore(start)
      if (cp && start - cp.line - 1 <= WARM_MAX_LINES) {
        const warmFrom = cp.line + 1
        const warmCount = start - warmFrom
        const warmTexts = await fetchText(warmFrom, warmCount)
        if (warmTexts.length === warmCount) {
          stack = this.warmUp(warmFrom, warmTexts, cp.stack as StateStack)
        } else {
          stack = null // 前置文本不可得（文件收缩等），按初始栈
        }
      }
      // 无检查点：初始栈直跑
    } else if (start > 0) {
      stack = this.cache.lineEndOf(start - 1) as StateStack
    }
    const out: TokenLine[] = []
    for (let i = 0; i < texts.length; i += 1) {
      const lineNo = start + i
      const r = this.grammar.tokenizeLine(texts[i], stack)
      out.push({
        lineNo,
        tokens: r.tokens.map((t) => ({
          start: t.startIndex,
          end: t.endIndex,
          scopes: [...t.scopes],
        })),
      })
      stack = r.ruleStack
      this.cache.rememberLineEnd(lineNo, stack)
    }
    return out
  }

  /** 从检查点逐行推进（预热），返回推进后的栈 */
  private warmUp(from: number, warmTexts: string[], stack: StateStack): StateStack {
    let cur = stack
    for (let i = 0; i < warmTexts.length; i += 1) {
      const r = this.grammar!.tokenizeLine(warmTexts[i], cur)
      cur = r.ruleStack
      this.cache.rememberLineEnd(from + i, cur)
    }
    return cur
  }
}
