// 颜色格式互转内核（W2 color-converter，纯函数）：HEX / RGB / HSL

import { bridgeT } from '@pkg/utils'

export interface RgbColor {
  r: number
  g: number
  b: number
}

export interface HslColor {
  h: number
  s: number
  l: number
}

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))

/** '#rrggbb' / '#rgb' → RGB；非法输入抛错 */
export function hexToRgb(hex: string): RgbColor {
  const normalized = hex.trim().replace(/^#/, '')
  const full = normalized.length === 3
    ? normalized.split('').map((ch) => ch + ch).join('')
    : normalized
  if (!/^[0-9a-fA-F]{6}$/.test(full)) throw new Error(bridgeT('tools.ui.utils.color.badHex'))
  return {
    r: Number.parseInt(full.slice(0, 2), 16),
    g: Number.parseInt(full.slice(2, 4), 16),
    b: Number.parseInt(full.slice(4, 6), 16)
  }
}

export const rgbToHex = ({ r, g, b }: RgbColor): string =>
  '#' + [r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('')

/** 'rgb(79, 110, 247)' / '79,110,247' → RGB */
export function parseRgb(text: string): RgbColor {
  const match = text.trim().match(/^rgba?\(\s*(\d+)\s*[,\s]\s*(\d+)\s*[,\s]\s*(\d+)/i)
  if (!match) throw new Error(bridgeT('tools.ui.utils.color.badRgb'))
  const color = { r: Number(match[1]), g: Number(match[2]), b: Number(match[3]) }
  if (color.r > 255 || color.g > 255 || color.b > 255) throw new Error(bridgeT('tools.ui.utils.color.rgbRange'))
  return color
}

/** RGB → HSL（算法同 CSS Color 4） */
export function rgbToHsl({ r, g, b }: RgbColor): HslColor {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  let h = 0
  let s = 0
  if (max !== min) {
    const d = max - min
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
    switch (max) {
      case rn: h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60; break
      case gn: h = ((bn - rn) / d + 2) * 60; break
      default: h = ((rn - gn) / d + 4) * 60
    }
  }
  return { h: Math.round(h), s: Math.round(s * 100), l: Math.round(l * 100) }
}

export function formatRgb({ r, g, b }: RgbColor): string {
  return `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`
}

export function formatHsl({ h, s, l }: HslColor): string {
  return `hsl(${h}, ${s}%, ${l}%)`
}

/** 任意输入（hex/rgb/hsl）→ 全部格式；解析失败抛错 */
export function parseColorToAll(text: string): {
  hex: string
  rgb: string
  hsl: string
  rgbRaw: RgbColor
} {
  const trimmed = text.trim()
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(trimmed)) {
    const rgbRaw = hexToRgb(trimmed)
    return { hex: rgbToHex(rgbRaw), rgb: formatRgb(rgbRaw), hsl: formatHsl(rgbToHsl(rgbRaw)), rgbRaw }
  }
  if (/^hsla?\(/i.test(trimmed)) {
    const match = trimmed.match(/^hsla?\(\s*(\d+)[,\s]+(\d+)%?[,\s]+(\d+)%?/i)
    if (!match) throw new Error(bridgeT('tools.ui.utils.color.badHsl'))
    const hsl = { h: Number(match[1]), s: Number(match[2]), l: Number(match[3]) }
    const rgbRaw = hslToRgb(hsl)
    return { hex: rgbToHex(rgbRaw), rgb: formatRgb(rgbRaw), hsl: formatHsl(hsl), rgbRaw }
  }
  const rgbRaw = parseRgb(trimmed)
  return { hex: rgbToHex(rgbRaw), rgb: formatRgb(rgbRaw), hsl: formatHsl(rgbToHsl(rgbRaw)), rgbRaw }
}

/** HSL → RGB */
export function hslToRgb({ h, s, l }: HslColor): RgbColor {
  const sn = clamp(s, 0, 100) / 100
  const ln = clamp(l, 0, 100) / 100
  const c = (1 - Math.abs(2 * ln - 1)) * sn
  const hp = ((h % 360) + 360) % 360 / 60
  const x = c * (1 - Math.abs((hp % 2) - 1))
  const [r1, g1, b1] =
    hp < 1 ? [c, x, 0] : hp < 2 ? [x, c, 0] : hp < 3 ? [0, c, x] : hp < 4 ? [0, x, c] : hp < 5 ? [x, 0, c] : [c, 0, x]
  const m = ln - c / 2
  return { r: (r1 + m) * 255, g: (g1 + m) * 255, b: (b1 + m) * 255 }
}
