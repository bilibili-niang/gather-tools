/**
 * hex 视图渲染数据（M3：二进制/未知格式的兜底查看，铁律 3）
 *
 * 经典双列布局：offset 列 + hex 列（16B/行）+ ascii 列。
 * 纯函数不触 DOM，虚拟滚动逐行喂字节。
 */

export const BYTES_PER_ROW = 16

export interface HexRow {
  /** 该行首字节的文件偏移 */
  offset: number
  /** hex 文本（2 位大写，不足 BYTES_PER_ROW 以空串占位） */
  hex: string[]
  /** ascii 列（不可打印 → '.'） */
  ascii: string
}

/** 0x20~0x7E 可打印 ASCII，其余显示 '.' */
export function printableChar(b: number): string {
  return b >= 0x20 && b <= 0x7e ? String.fromCharCode(b) : '.'
}

/** 单字节 hex 文本（大写两位） */
export function hexByte(b: number): string {
  return b.toString(16).padStart(2, '0').toUpperCase()
}

/** 偏移列文本（8 位十六进制，GB 级文件也在 8 位内） */
export function hexOffset(offset: number): string {
  return offset.toString(16).padStart(8, '0').toUpperCase()
}

/**
 * 把一段连续字节切成 HexRow 列表。
 * `bytes` 必须从 `startOffset` 开始；末行不足 16 字节时 hex/ascii 短排。
 */
export function hexRows(bytes: Uint8Array, startOffset: number): HexRow[] {
  const rows: HexRow[] = []
  for (let i = 0; i < bytes.length; i += BYTES_PER_ROW) {
    const chunk = bytes.subarray(i, i + BYTES_PER_ROW)
    const hex: string[] = []
    let ascii = ''
    for (let j = 0; j < BYTES_PER_ROW; j += 1) {
      if (j < chunk.length) {
        hex.push(hexByte(chunk[j]))
        ascii += printableChar(chunk[j])
      } else {
        hex.push('') // 行尾占位，保持列对齐
      }
    }
    rows.push({ offset: startOffset + i, hex, ascii })
  }
  return rows
}

/** 文件大小 → hex 视图总行数（向上取整） */
export function hexRowCount(fileSize: number): number {
  if (fileSize <= 0) return 0
  return Math.ceil(fileSize / BYTES_PER_ROW)
}
