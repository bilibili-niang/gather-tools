/**
 * JWT 鉴权工具
 * 提供 jwt 加密、解密和请求头提取功能
 * 框架无关设计，密钥通过参数注入
 */

import jwt, { type JwtPayload } from 'jsonwebtoken'

/**
 * 默认密钥：优先从环境变量 JWT_SECRET 读取，回退到 'secret'
 * 实际源码位于 @/constant/jwt.ts：export const salt = process.env.JWT_SECRET || 'secret'
 */
function getDefaultSecret(): string {
  return process.env.JWT_SECRET || 'secret'
}

/**
 * 默认过期时间
 */
function getDefaultExpiresIn(): string {
  return process.env.JWT_EXPIRES_IN || '48h'
}

/**
 * JWT 加密
 * @param data 需要加密的数据
 * @param secret 密钥（可选，默认从 process.env.JWT_SECRET 读取）
 * @param expiresIn 过期时间（可选，默认 '48h'）
 */
export function jwtEncryption(
  data: object,
  secret?: string,
  expiresIn?: string
): string {
  return jwt.sign(data, secret ?? getDefaultSecret(), {
    expiresIn: expiresIn ?? getDefaultExpiresIn(),
  })
}

/**
 * JWT 解密
 * @param token 需要解密的 token
 * @param secret 密钥（可选）
 */
export function jwtDecrypt(token: string, secret?: string): string | JwtPayload {
  return jwt.verify(token, secret ?? getDefaultSecret())
}

/**
 * 从请求头提取 JWT Token
 * 支持 Authorization: Bearer xxx、Blade-Auth、blade-auth、bladeauth 等格式
 *
 * @param getHeader 从上下文获取 header 的函数
 * @returns token 字符串或 null
 */
export function getTokenFromHeader(
  getHeader: (key: string) => string
): string | null {
  // 1. 优先尝试从 Authorization Header 获取 Bearer Token
  const authHeader = getHeader('Authorization')
  if (authHeader && /^Bearer\s+/i.test(authHeader)) {
    return authHeader.replace(/^Bearer\s+/i, '')
  }

  // 2. 尝试从 Blade-Auth Header 获取（支持 Bearer 前缀或纯 Token）
  const bladeAuth =
    getHeader('Blade-Auth') ||
    getHeader('blade-auth') ||
    getHeader('bladeauth')
  if (bladeAuth) {
    if (/^Bearer\s+/i.test(bladeAuth)) {
      return bladeAuth.replace(/^Bearer\s+/i, '')
    }
    return bladeAuth
  }

  return null
}

/**
 * 获取当前登录用户 ID（Koa Context 版本）
 * 优先从 ctx.decode 读取（某些中间件已写入），否则从请求头解密 JWT
 *
 * ⚠️ 此函数依赖 Koa Context 类型（使用 ctx.decode），暂不抽到框架无关版本
 *
 * @param ctx Koa Context
 * @returns 用户 ID 字符串或 null
 */
export function getCurrentUserId(
  ctx: { decode?: JwtPayload | string; get: (key: string) => string }
): string | null {
  const decoded = ctx.decode
  if (decoded && typeof decoded !== 'string' && decoded.id) {
    return String(decoded.id)
  }

  const token = getTokenFromHeader((key) => ctx.get(key))
  if (!token) return null
  try {
    const payload = jwtDecrypt(token)
    if (typeof payload !== 'string' && payload?.id) {
      return String(payload.id)
    }
    return null
  } catch {
    return null
  }
}

// 类型导出
export { JwtPayload }
