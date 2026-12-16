// JSON 系工具内核（W2 json-diff / json-to-csv / jwt-parser 等共用，纯函数）
import { bridgeT } from '@pkg/utils'
import { base64ToBytes } from './binary'
import { splitMarkdownRow } from './markdownTable'

// —— JSON 结构化 diff —— //

export interface JsonDiffRow {
  /** 变化路径（数组段用 [i]） */
  path: string
  kind: 'added' | 'removed' | 'changed'
  left: string
  right: string
}

const stableStringify = (value: unknown): string => {
  if (value === undefined) return 'undefined'
  return JSON.stringify(value, null, 2) ?? String(value)
}

/** 递归比较两个已解析的 JSON 值，输出差异行 */
export function diffJson(left: unknown, right: unknown, path = '$', rows: JsonDiffRow[] = []): JsonDiffRow[] {
  const leftType = left === null ? 'null' : Array.isArray(left) ? 'array' : typeof left
  const rightType = right === null ? 'null' : Array.isArray(right) ? 'array' : typeof right

  if (leftType !== rightType) {
    rows.push({ path, kind: 'changed', left: stableStringify(left), right: stableStringify(right) })
    return rows
  }

  if (leftType === 'object') {
    const leftObj = left as Record<string, unknown>
    const rightObj = right as Record<string, unknown>
    const keys = [...new Set([...Object.keys(leftObj), ...Object.keys(rightObj)])]
    for (const key of keys) {
      const childPath = `${path}.${key}`
      if (!(key in leftObj)) {
        rows.push({ path: childPath, kind: 'added', left: '', right: stableStringify(rightObj[key]) })
      } else if (!(key in rightObj)) {
        rows.push({ path: childPath, kind: 'removed', left: stableStringify(leftObj[key]), right: '' })
      } else {
        diffJson(leftObj[key], rightObj[key], childPath, rows)
      }
    }
    return rows
  }

  if (leftType === 'array') {
    const leftArr = left as unknown[]
    const rightArr = right as unknown[]
    const max = Math.max(leftArr.length, rightArr.length)
    for (let i = 0; i < max; i += 1) {
      const childPath = `${path}[${i}]`
      if (i >= leftArr.length) {
        rows.push({ path: childPath, kind: 'added', left: '', right: stableStringify(rightArr[i]) })
      } else if (i >= rightArr.length) {
        rows.push({ path: childPath, kind: 'removed', left: stableStringify(leftArr[i]), right: '' })
      } else {
        diffJson(leftArr[i], rightArr[i], childPath, rows)
      }
    }
    return rows
  }

  if (left !== right) {
    rows.push({ path, kind: 'changed', left: stableStringify(left), right: stableStringify(right) })
  }
  return rows
}

// —— JSON ↔ CSV —— //

const escapeCsvCell = (value: unknown): string => {
  const text = value === null || value === undefined ? '' : String(value)
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`
  return text
}

/** 对象数组（或对象）→ CSV；数组为空抛错 */
export function jsonToCsv(input: string): string {
  const parsed: unknown = JSON.parse(input)
  const records: unknown[] = Array.isArray(parsed)
    ? parsed
    : Array.isArray((parsed as { data?: unknown })?.data)
      ? ((parsed as { data: unknown[] }).data)
      : [parsed]

  // 提取字段：首个记录起全量扫描，保序（后出现的字段列在后面）
  const columns: string[] = []
  for (const record of records) {
    if (record && typeof record === 'object' && !Array.isArray(record)) {
      for (const key of Object.keys(record as Record<string, unknown>)) {
        if (!columns.includes(key)) columns.push(key)
      }
    }
  }
  if (!columns.length) throw new Error(bridgeT('tools.ui.utils.json.objArray'))

  const lines = [columns.map(escapeCsvCell).join(',')]
  for (const record of records) {
    const obj = (record ?? {}) as Record<string, unknown>
    lines.push(columns.map((col) => escapeCsvCell(col in obj ? obj[col] : '')).join(','))
  }
  return lines.join('\n')
}

/** CSV 文本 → 对象数组（RFC 4180 引号规则，支持 \r\n） */
export function parseCsv(input: string): Record<string, string>[] {
  const text = input.replace(/^\uFEFF/, '')
  const records: string[][] = []
  let field = ''
  let record: string[] = []
  let inQuotes = false
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i += 1
        } else {
          inQuotes = false
        }
      } else {
        field += ch
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      record.push(field)
      field = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1
      record.push(field)
      field = ''
      if (record.length > 1 || record[0] !== '') records.push(record)
      record = []
    } else {
      field += ch
    }
  }
  record.push(field)
  if (record.length > 1 || record[0] !== '') records.push(record)
  if (!records.length) throw new Error(bridgeT('tools.ui.utils.json.noParseable'))

  const [header, ...dataRows] = records
  return dataRows.map((row) => Object.fromEntries(header.map((col, idx) => [col, row[idx] ?? ''])))
}

/** 对象数组 → Markdown 表格 */
export function recordsToMarkdownTable(records: Record<string, string>[]): string {
  if (!records.length) throw new Error(bridgeT('tools.ui.utils.json.noData'))
  const columns = Object.keys(records[0])
  const lines = [
    `| ${columns.join(' | ')} |`,
    `| ${columns.map(() => '---').join(' | ')} |`,
    ...records.map((row) => `| ${columns.map((col) => String(row[col] ?? '').replace(/\|/g, '\\|')).join(' | ')} |`)
  ]
  return lines.join('\n')
}

/** Markdown 表格 → 对象数组 */
export function markdownTableToRecords(input: string): Record<string, string>[] {
  const lines = input
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.startsWith('|') && l.endsWith('|') && l.length > 1)
  if (lines.length < 2) throw new Error(bridgeT('tools.ui.utils.json.noMdTable'))
  // 切分共用 splitMarkdownRow：处理 \| 转义，含竖线的单元格不再被错拆（内核见 utils/markdownTable.ts）
  const header = splitMarkdownRow(lines[0])
  // 跳过分隔行（第二行全是 ---/:--- 等）
  const dataLines = lines[1].replace(/[|\s:-]/g, '') === '' ? lines.slice(2) : lines.slice(1)
  return dataLines.map((line) => {
    const cells = splitMarkdownRow(line)
    return Object.fromEntries(header.map((col, idx) => [col, cells[idx] ?? '']))
  })
}

/** Markdown 表格 → CSV（组合：解析 → 统一 CSV 转义输出） */
export function markdownTableToCsv(input: string): string {
  const records = markdownTableToRecords(input)
  const columns = Object.keys(records[0] ?? {})
  if (!columns.length) throw new Error(bridgeT('tools.ui.utils.json.noColumn'))
  return [
    columns.map(escapeCsvCell).join(','),
    ...records.map((row) => columns.map((col) => escapeCsvCell(row[col])).join(','))
  ].join('\n')
}

// —— JWT —— //

export interface JwtPayload {
  header: unknown
  payload: unknown
  signature: string
}

const base64UrlDecode = (input: string): string => {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/')
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4)
  return new TextDecoder().decode(base64ToBytes(padded))
}

/** JWT 三段解析（不校验签名）；格式非法抛错 */
export function parseJwt(token: string): JwtPayload {
  const parts = token.trim().split('.')
  if (parts.length !== 3 || parts.some((p) => !p)) throw new Error(bridgeT('tools.ui.utils.json.jwtSegs'))
  try {
    return {
      header: JSON.parse(base64UrlDecode(parts[0])),
      payload: JSON.parse(base64UrlDecode(parts[1])),
      signature: parts[2]
    }
  } catch (e) {
    throw new Error(bridgeT('tools.ui.utils.json.segDecode', { msg: (e as Error).message }))
  }
}

// —— Basic Auth —— //

export function buildBasicAuthHeader(username: string, password: string): string {
  const token = btoa(`${username}:${password}`)
  return `Basic ${token}`
}
