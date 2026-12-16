/**
 * WCAG 对比度护栏（主题文档 §3.4）：用户自定义 accent 时，
 * 按钮文字色自动取黑/白中对比更优者，并给出达标判定。
 */

/** #RGB / #RRGGBB → [r,g,b] 0~255；非法输入 null（显式拒绝不猜） */
export function parseHexColor(hex: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return null
  const h = m[1]
  if (h.length === 3) {
    return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16)]
  }
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
}

function channelLuminance(c: number): number {
  const s = c / 255
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
}

/** WCAG 相对亮度 */
export function relativeLuminance(hex: string): number | null {
  const rgb = parseHexColor(hex)
  if (!rgb) return null
  return 0.2126 * channelLuminance(rgb[0]) + 0.7152 * channelLuminance(rgb[1]) + 0.0722 * channelLuminance(rgb[2])
}

/** WCAG 对比度（1~21） */
export function contrastRatio(a: string, b: string): number | null {
  const la = relativeLuminance(a)
  const lb = relativeLuminance(b)
  if (la === null || lb === null) return null
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la]
  return (hi + 0.05) / (lo + 0.05)
}

/** accent 上的文字色：黑/白取对比更优者（WCAG AA 组件 3:1 线） */
export function bestForegroundOn(accent: string): { color: '#000000' | '#ffffff'; ratio: number; passesAA: boolean } {
  const white = contrastRatio(accent, '#ffffff') ?? 1
  const black = contrastRatio(accent, '#000000') ?? 1
  const color = black >= white ? '#000000' : '#ffffff'
  const ratio = Math.max(white, black)
  return { color, ratio, passesAA: ratio >= 3 }
}
