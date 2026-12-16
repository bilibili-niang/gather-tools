// 轻量 Markdown → HTML 渲染内核（W3 markdown-to-html，纯函数，零第三方依赖）
// 支持：标题/粗斜体/行内码/围栏码块/有序无序列表/引用/链接/图片/表格/分隔线/段落
// 安全：先整体 HTML 转义再生成受控标签（无 v-html 注入面）；链接 href 走协议白名单
import { splitMarkdownRow } from './markdownTable'

const escapeHtml = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** 行内元素：粗体/斜体/行内码/链接/图片/删除线（输入已转义） */
function renderInline(escaped: string): string {
  let text = escaped
  // 行内码优先（内部不再解析其它标记）
  text = text.replace(/`([^`]+)`/g, '<code>$1</code>')
  // 图片 ![alt](src)
  text = text.replace(
    /!\[([^\]]*)\]\(([^)\s]+)\)/g,
    '<img src="$2" alt="$1" />'
  )
  // 链接 [text](url)：href 白名单（http/https/#/mailto），其余伪协议（javascript:/data: 等）只保留链接文字纯文本
  text = text.replace(
    /\[([^\]]+)\]\(([^)\s]+)\)/g,
    (_match: string, linkText: string, url: string) =>
      /^(https?:|mailto:|#)/i.test(url)
        ? `<a href="${url}" rel="noopener noreferrer" target="_blank">${linkText}</a>`
        : linkText
  )
  text = text.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>')
  text = text.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  text = text.replace(/\*([^*]+)\*/g, '<em>$1</em>')
  text = text.replace(/~~([^~]+)~~/g, '<del>$1</del>')
  return text
}

const isTableRow = (line: string): boolean => /^\|.*\|$/.test(line.trim())
const isTableDivider = (line: string): boolean => /^\|[\s:|-]+\|$/.test(line.trim())

function renderTable(lines: string[], startIndex: number): { html: string; nextIndex: number } {
  // 切分共用 splitMarkdownRow：处理 \| 转义，含竖线的单元格不再被错拆（内核见 utils/markdownTable.ts）
  const header = splitMarkdownRow(lines[startIndex])
  let i = startIndex + 1
  if (i < lines.length && isTableDivider(lines[i])) i += 1
  const bodyRows: string[][] = []
  while (i < lines.length && isTableRow(lines[i])) {
    bodyRows.push(splitMarkdownRow(lines[i]))
    i += 1
  }
  const thead = `<thead><tr>${header.map((c) => `<th>${renderInline(c)}</th>`).join('')}</tr></thead>`
  const tbody = `<tbody>${bodyRows
    .map((row) => `<tr>${header.map((_, idx) => `<td>${renderInline(row[idx] ?? '')}</td>`).join('')}</tr>`)
    .join('')}</tbody>`
  return { html: `<table>${thead}${tbody}</table>`, nextIndex: i }
}

/** Markdown → HTML 片段（不含 <html> 外壳） */
export function markdownToHtml(source: string): string {
  const lines = escapeHtml(source.replace(/\r\n/g, '\n')).split('\n')
  const out: string[] = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i]
    const trimmed = line.trim()

    // 空行
    if (!trimmed) {
      i += 1
      continue
    }

    // 围栏代码块
    if (trimmed.startsWith('```')) {
      const codeLines: string[] = []
      i += 1
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i])
        i += 1
      }
      i += 1 // 跳过收尾 ```
      out.push(`<pre><code>${codeLines.join('\n')}</code></pre>`)
      continue
    }

    // 标题
    const heading = trimmed.match(/^(#{1,6})\s+(.*)$/)
    if (heading) {
      const level = heading[1].length
      out.push(`<h${level}>${renderInline(heading[2])}</h${level}>`)
      i += 1
      continue
    }

    // 分隔线
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      out.push('<hr />')
      i += 1
      continue
    }

    // 引用块
    if (trimmed.startsWith('&gt;')) {
      const quoteLines: string[] = []
      while (i < lines.length && lines[i].trim().startsWith('&gt;')) {
        quoteLines.push(lines[i].trim().replace(/^&gt;\s?/, ''))
        i += 1
      }
      out.push(`<blockquote>${renderInline(quoteLines.join(' '))}</blockquote>`)
      continue
    }

    // 表格
    if (isTableRow(line) && i + 1 < lines.length && isTableDivider(lines[i + 1])) {
      const { html, nextIndex } = renderTable(lines, i)
      out.push(html)
      i = nextIndex
      continue
    }

    // 无序列表
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = []
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        items.push(`<li>${renderInline(lines[i].trim().replace(/^[-*+]\s+/, ''))}</li>`)
        i += 1
      }
      out.push(`<ul>${items.join('')}</ul>`)
      continue
    }

    // 有序列表
    if (/^\d+[.、]\s+/.test(trimmed)) {
      const items: string[] = []
      while (i < lines.length && /^\d+[.、]\s+/.test(lines[i].trim())) {
        items.push(`<li>${renderInline(lines[i].trim().replace(/^\d+[.、]\s+/, ''))}</li>`)
        i += 1
      }
      out.push(`<ol>${items.join('')}</ol>`)
      continue
    }

    // 段落（连续非空行合并）
    const paragraphLines: string[] = []
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,6}\s|[-*+]\s|\d+[.、]\s|&gt;|```|\|)/.test(lines[i].trim())
    ) {
      paragraphLines.push(lines[i].trim())
      i += 1
    }
    if (paragraphLines.length) {
      out.push(`<p>${renderInline(paragraphLines.join(' '))}</p>`)
    } else {
      i += 1 // 兜底防死循环
    }
  }

  return out.join('\n')
}
