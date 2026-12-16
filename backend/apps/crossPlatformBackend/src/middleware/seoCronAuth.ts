import { Context, Next } from 'koa'
import { ctxBody, ResponseCode } from '@/utils'

/**
 * SEO Cron 鉴权中间件
 *
 * 校验请求头 `X-Secret` 与后端 env `SEO_PUSH_SECRET` 是否严格匹配。
 * 仅用于 `/api/seo/cron-trigger` 接口（Vercel Serverless Function 入口）。
 *
 * 错误码约定：
 * - 50002  服务端 SEO_PUSH_SECRET 未配置
 * - 40302  X-Secret 缺失或不匹配（鉴权失败）
 *
 * 注意：失败时直接写 `ctx.body` 并 return，不再调用 `await next()`。
 */
export const seoCronAuth = async (ctx: Context, next: Next) => {
  // Koa 会把 header 统一转成小写，但保险起见两种写法都兼容
  const provided = (ctx.headers['x-secret'] || ctx.headers['X-Secret']) as string | undefined
  const expected = process.env.SEO_PUSH_SECRET

  // 服务端没配置 Secret，属于配置错误
  if (!expected) {
    ctx.body = ctxBody({
      success: false,
      code: ResponseCode.SEO_AUTH_CONFIG_MISSING,
      msg: '服务端 SEO_PUSH_SECRET 未配置',
      data: null
    })
    return
  }

  // X-Secret 缺失或不匹配，鉴权失败
  if (!provided || provided !== expected) {
    ctx.body = ctxBody({
      success: false,
      code: ResponseCode.SEO_AUTH_FORBIDDEN,
      msg: 'X-Secret 缺失或不匹配',
      data: null
    })
    return
  }

  await next()
}