// SVG 占位图内核（W4 svg-placeholder-generator）：生成占位 SVG 字符串/Base64，纯函数
import { bytesToBase64 } from './binary'

export interface SvgPlaceholderInput {
  width: number
  height: number
  text?: string
  bgColor: string
  textColor: string
  fontSize?: number
}

/** 生成占位图 SVG（内容自适应文字尺寸） */
export function buildSvgPlaceholder(input: SvgPlaceholderInput): string {
  const width = Math.max(1, Math.min(8000, Math.round(input.width)))
  const height = Math.max(1, Math.min(8000, Math.round(input.height)))
  const fontSize = Math.max(
    8,
    Math.round(input.fontSize ?? Math.min(width, height) / (input.text && input.text.length > 4 ? 6 : 4))
  )
  const text = (input.text || `${width}×${height}`).replace(/[<>&]/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[ch] as string))
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `  <rect width="${width}" height="${height}" fill="${input.bgColor}"/>`,
    `  <text x="50%" y="50%" text-anchor="middle" dominant-baseline="central" fill="${input.textColor}" font-family="sans-serif" font-size="${fontSize}">${text}</text>`,
    '</svg>'
  ].join('\n')
}

/** SVG → data:image/svg+xml;base64, URL（Unicode 安全，编解码内核见 utils/binary.ts） */
export function svgToDataUrl(svg: string): string {
  return `data:image/svg+xml;base64,${bytesToBase64(new TextEncoder().encode(svg))}`
}
