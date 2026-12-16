/**
 * xlsx/xls 解析纯函数层（viewers/sheet/）
 *
 * SheetJS 负责 unzip + sheet XML 解码；本模块只做「工作簿 → 表格模型」的纯转换，
 * 便于单测（测试里用 XLSX.write 构造内存工作簿做往返校验）。
 * 本文件被 SheetView 动态 import（xlsx 体积大，进独立 chunk 不占首屏）。
 */

import * as XLSX from 'xlsx'

/** 单个 sheet 的表格模型（首行作表头，与 CSV 视图同构） */
export interface SheetTable {
  header: string[]
  rows: string[][]
  /** 超过行数上限被截断（UI 黄条明示） */
  truncated: boolean
}

/** 预览行数上限（与 CSV 视图 MAX_ROWS 对齐） */
export const SHEET_MAX_ROWS = 100_000

/** 工作簿 sheet 名列表（保持声明顺序） */
export function sheetNamesOf(wb: XLSX.WorkBook): string[] {
  return wb.SheetNames.slice()
}

/**
 * sheet → 表格模型。`raw: false` 让数值/日期按显示格式转字符串（预览语义）；
 * 缺失单元格补空串；行数超限截断。
 */
export function sheetToTable(wb: XLSX.WorkBook, name: string, maxRows = SHEET_MAX_ROWS): SheetTable {
  const ws = wb.Sheets[name]
  if (!ws) return { header: [], rows: [], truncated: false }
  const matrix = XLSX.utils.sheet_to_json<string[]>(ws, { header: 1, raw: false, defval: '' })
  const truncated = matrix.length > maxRows + 1
  const limited = truncated ? matrix.slice(0, maxRows + 1) : matrix
  if (limited.length === 0) return { header: [], rows: [], truncated: false }
  const [first, ...rest] = limited
  const header = (first ?? []).map((c) => (c == null ? '' : String(c)))
  const rows = rest.map((r) => (r ?? []).map((c) => (c == null ? '' : String(c))))
  return { header, rows, truncated }
}

/** 从原始字节加载工作簿（xlsx/xls 二进制容器统一入口，供 SheetView 调用） */
export function loadWorkbook(data: Uint8Array): XLSX.WorkBook {
  return XLSX.read(data, { type: 'array' })
}
