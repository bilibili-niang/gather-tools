/**
 * JWT 工具函数
 * 用于解析 JWT token 和检查有效性
 */

export interface JwtPayload {
  exp?: number  // 过期时间戳（秒）
  iat?: number  // 签发时间戳（秒）
  sub?: string  // 主题
  [key: string]: any
}

/**
 * 解析 JWT token 的 payload 部分
 * @param token JWT token 字符串
 * @returns 解析后的 payload 对象，解析失败返回 null
 */
export function parseJwt(token: string): JwtPayload | null {
  try {
    if (!token || typeof token !== 'string') {
      return null
    }

    // JWT 格式: header.payload.signature
    const parts = token.split('.')
    if (parts.length !== 3) {
      return null
    }

    // 解码 payload (第二部分)
    const payload = parts[1]
    
    // Base64Url 解码
    const decoded = base64UrlDecode(payload)
    if (!decoded) {
      return null
    }

    return JSON.parse(decoded) as JwtPayload
  } catch (error) {
    console.warn('JWT 解析失败:', error)
    return null
  }
}

/**
 * 检查 JWT token 是否有效（未过期）
 * @param token JWT token 字符串
 * @param bufferSeconds 缓冲时间（秒），默认 60 秒
 * @returns true 表示有效（未过期），false 表示已过期或无效
 */
export function isJwtValid(token: string, bufferSeconds: number = 60): boolean {
  if (!token) {
    return false
  }

  const payload = parseJwt(token)
  if (!payload) {
    return false
  }

  // 如果没有 exp 字段，视为有效
  if (!payload.exp) {
    return true
  }

  // 当前时间戳（秒）
  const now = Math.floor(Date.now() / 1000)
  
  // 检查是否过期（考虑缓冲时间）
  return payload.exp > (now + bufferSeconds)
}

/**
 * Base64Url 解码
 * @param str Base64Url 编码的字符串
 * @returns 解码后的字符串
 */
function base64UrlDecode(str: string): string | null {
  try {
    // 替换 URL 安全字符
    let base64 = str.replace(/-/g, '+').replace(/_/g, '/')
    
    // 补齐 padding
    const pad = base64.length % 4
    if (pad) {
      if (pad === 2) {
        base64 += '=='
      } else if (pad === 3) {
        base64 += '='
      }
    }

    // 解码
    return decodeURIComponent(
      atob(base64)
        .split('')
        .map(c => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    )
  } catch (error) {
    console.warn('Base64Url 解码失败:', error)
    return null
  }
}
