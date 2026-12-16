// 字节流 ↔ base64 编解码公共内核（cryptoTools / textTransform / jsonTools / svgPlaceholder 共用，纯函数）
// Unicode 安全：按字节循环而非对整串 String.fromCharCode，大输入不爆栈

/** 字节流 → base64 字符串 */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i])
  return btoa(binary)
}

/** base64 字符串 → 字节流 */
export function base64ToBytes(text: string): Uint8Array {
  const binary = atob(text)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}
