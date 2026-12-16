/**
 * CSV 解析（RFC 4180 状态机）：处理引号内逗号/双引号转义/引号内换行（跨行字段）。
 *
 * 行协议按 \n 切行，引号未闭合的行累积下一行——`CsvAssembler.feed(line)` 逐行喂，
 * 吐出完整逻辑行；表头之后数据行列数对齐规则：缺补空串、多截断（显式规则）。
 */

export class CsvAssembler {
  private buffer = ''
  private inQuotes = false

  /** 喂入物理行，返回完整逻辑行（null = 引号未闭合，继续累积） */
  feed(line: string): string | null {
    this.buffer += this.buffer === '' ? line : `\n${line}`
    this.inQuotes = this.countTrailingOpenQuotes(this.buffer)
    if (this.inQuotes) return null
    const out = this.buffer
    this.buffer = ''
    return out
  }

  /** 文件读完仍有 buffer（引号未闭合到 EOF）= 契约破坏，作为最后一行吐出 */
  flush(): string | null {
    if (this.buffer === '') return null
    const out = this.buffer
    this.buffer = ''
    return out
  }

  /** 引号计数（跳过 \" 转义对）判断是否处于开引号状态 */
  private countTrailingOpenQuotes(s: string): boolean {
    let quotes = 0
    for (let i = 0; i < s.length; i++) {
      if (s[i] === '"') {
        if (s[i + 1] === '"' && quotes % 2 === 1) {
          i += 1 // 引号内的 "" 转义，跳过
          continue
        }
        quotes += 1
      } else if (s[i] === '\n' && quotes % 2 === 0) {
        quotes = 0 // 行边界重置（未完成引号跨行时保留计数）
      }
    }
    return quotes % 2 === 1
  }
}

/** 解析单条逻辑行 → 单元格数组（RFC 4180：引号包裹 + "" 转义） */
export function parseCsvLine(line: string): string[] {
  const cells: string[] = []
  let cur = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"'
          i += 1
        } else {
          inQuotes = false
        }
      } else {
        cur += ch
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      cells.push(cur)
      cur = ''
    } else {
      cur += ch
    }
  }
  cells.push(cur)
  return cells
}

/** 逻辑行数组 → 二维表（首行为表头；数据行列数对齐表头：缺补空、多截断） */
export function buildTable(logicalLines: string[]): { header: string[]; rows: string[][] } {
  if (logicalLines.length === 0) return { header: [], rows: [] }
  const header = parseCsvLine(logicalLines[0] ?? '')
  const rows: string[][] = []
  for (let i = 1; i < logicalLines.length; i++) {
    const cells = parseCsvLine(logicalLines[i] ?? '')
    if (cells.length < header.length) {
      while (cells.length < header.length) cells.push('')
    } else if (cells.length > header.length) {
      cells.length = header.length
    }
    rows.push(cells)
  }
  return { header, rows }
}
