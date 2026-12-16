// Markdown 表格行切分公共内核（jsonTools / markdownRender 共用，纯函数）

/**
 * 切分一行 Markdown 表格为单元格数组（行首尾竖线包裹形态）。
 * 处理 \| 转义：切分前用占位符保护，输出单元格还原为字面 | 并去掉转义反斜杠。
 */
export function splitMarkdownRow(line: string): string[] {
  const PLACEHOLDER = '\u0000'
  return line
    .trim()
    .slice(1, -1)
    .split('\\|')
    .join(PLACEHOLDER)
    .split('|')
    .map((cell) => cell.trim().split(PLACEHOLDER).join('|'))
}
