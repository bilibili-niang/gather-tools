/**
 * Markdown 渲染器抽象（ADR-006：解析器可切换，设置页即选即效）
 *
 * 接口契约：render 返回**已消毒**的 HTML 字符串——消毒在实现内部强制执行。
 * v1 内置 markdown-it（默认）/ marked；unified+rehype 管线按 ADR 后补（注册表结构已留位）。
 */

import MarkdownIt from 'markdown-it'
import { marked } from 'marked'
import { sanitizeHtml } from './sanitize'

export interface MarkdownRenderer {
  id: 'markdown-it' | 'marked'
  label: string
  /** 渲染并消毒，返回可直接 innerHTML 的 HTML */
  render(md: string): string
}

const markdownItRenderer: MarkdownRenderer = {
  id: 'markdown-it',
  label: 'markdown-it（默认）',
  render(md: string): string {
    const engine = new MarkdownIt({ html: true, linkify: true, breaks: false })
    return sanitizeHtml(engine.render(md))
  },
}

const markedRenderer: MarkdownRenderer = {
  id: 'marked',
  label: 'marked（轻快）',
  render(md: string): string {
    // async: false → 同步返回 string（契约）
    return sanitizeHtml(marked.parse(md, { async: false }))
  },
}

const RENDERERS: Record<MarkdownRenderer['id'], MarkdownRenderer> = {
  'markdown-it': markdownItRenderer,
  marked: markedRenderer,
}

/** 取渲染器；未知 id 直接抛错（契约失败不静默降级） */
export function getMarkdownRenderer(id: MarkdownRenderer['id']): MarkdownRenderer {
  const r = RENDERERS[id]
  if (!r) throw new Error(`未知 Markdown 渲染器: ${id}`)
  return r
}

export function listMarkdownRenderers(): MarkdownRenderer[] {
  return Object.values(RENDERERS)
}
