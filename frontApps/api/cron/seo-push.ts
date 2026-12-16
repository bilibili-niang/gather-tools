/**
 * Vercel Serverless Function - SEO 定时推送入口
 *
 * 路径: /api/cron/seo-push
 * 触发: Vercel Cron（vercel.json 的 crons 字段）
 *
 * 鉴权链:
 *   1. Vercel Cron 调用本 Function 时，会在请求头里带 `Authorization: Bearer <CRON_SECRET>`
 *      （由 Vercel 自动注入，需在 Vercel 项目环境变量里配置 CRON_SECRET）
 *   2. 本 Function 校验 CRON_SECRET 是否匹配
 *   3. 鉴权通过后，调用后端 Koa 的 /api/seo/cron-trigger，
 *      并带上 X-Secret 让后端做第二次校验（防御 Vercel Function URL 被直接攻击）
 *
 * 依赖 Phase 2: 后端 Koa 的 /api/seo/cron-trigger 接口（详见 .docs/06-23/SEO主动推送URL索引功能需求.md §6.4）
 *
 * 环境变量（必须在 Vercel 项目里配置）:
 *   - CRON_SECRET       Vercel Cron 调用 Function 时注入的 Bearer Token（与 Vercel cron 配置一致）
 *   - BACKEND_BASE_URL  后端 Koa 的公网地址，例如 https://api.yourdomain.com
 *   - SEO_PUSH_SECRET   与后端约定好的 X-Secret 值（同一值要配在 Vercel 和后端 env）
 *
 * 调度: vercel.json crons 字段已配置 0 2 * * *（UTC 02:00 = 北京时间 10:00）
 */

import type { VercelRequest, VercelResponse } from '@vercel/node'

// ============== 类型定义 ==============

/**
 * 后端 /api/seo/cron-trigger 的标准响应
 * 详见需求文档 §6.4
 */
interface BackendCronResponse {
  code: number
  success: boolean
  msg: string
  data?: {
    totalUrls: number
    engines: Array<{
      engine: 'google_sitemap' | 'bing' | 'indexnow' | 'yandex'
      ok: number
      fail: number
      durationMs: number
    }>
    durationMs: number
  }
}

/**
 * Function 返回给 Vercel Cron 的响应结构
 * 不强制遵循 { code, success, msg, data }，因为 Vercel Cron 只看 HTTP 状态码
 */
interface CronHandlerResponse {
  success: boolean
  /** 是否触达后端 */
  triggered: boolean
  /** 后端汇总 */
  summary?: BackendCronResponse['data']
  /** 错误信息（success=false 时填充） */
  error?: string
  /** Function 端耗时（毫秒） */
  durationMs: number
  /** 触发类型（query.type，缺省 all） */
  type: string
  /** 时间戳（用于日志和避免缓存） */
  ts: number
}

// ============== 工具函数 ==============

/**
 * 提取 Bearer Token / 自定义 X-Secret
 * Vercel Cron 调用 Function 时带 Authorization: Bearer <CRON_SECRET>
 * 也兼容调用方显式传 X-Secret header（手动触发场景）
 */
function extractSecret(req: VercelRequest): string {
  // 1. Authorization: Bearer xxx
  const auth = req.headers.authorization
  if (typeof auth === 'string' && auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim()
  }
  // 2. X-Secret header
  const xSecret = req.headers['x-secret']
  if (typeof xSecret === 'string') {
    return xSecret.trim()
  }
  // 3. X-Cron-Secret header（与后端 cron-trigger 一致，备选）
  const xCronSecret = req.headers['x-cron-secret']
  if (typeof xCronSecret === 'string') {
    return xCronSecret.trim()
  }
  return ''
}

/**
 * 带超时的 fetch
 * Vercel Function Hobby 计划 timeout 10s，Pro 60s，默认 60s
 * 后端推送 256 条 URL 大概 5-15s，保险起见这里限制 55s
 */
async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, { ...init, signal: controller.signal })
    return res
  } finally {
    clearTimeout(timer)
  }
}

// ============== 主处理函数 ==============

export default async function handler(
  req: VercelRequest,
  res: VercelResponse,
): Promise<void> {
  const startTime = Date.now()
  const ts = startTime

  // ---------- 1. 强制设 no-store 缓存头 ----------
  // Vercel 默认会缓存 GET 响应，cron 任务必须实时执行
  // Cloudflare 也会缓存，加双保险
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate')
  res.setHeader('Pragma', 'no-cache')
  res.setHeader('Expires', '0')

  // ---------- 2. 提取 query 参数 ----------
  // 支持 ?type=all | ?type=bing | ?type=indexnow | ?type=yandex | ?type=google_sitemap
  // 默认 all（全量推）
  const type = (typeof req.query.type === 'string' ? req.query.type : 'all').toLowerCase()

  // ---------- 3. 鉴权 ----------
  const expectedSecret = process.env.CRON_SECRET || ''
  const providedSecret = extractSecret(req)

  if (!expectedSecret) {
    // 服务端没配 secret = 配置错误，返 500 避免静默失败
    console.error('[cron/seo-push] CRON_SECRET env not configured')
    const body: CronHandlerResponse = {
      success: false,
      triggered: false,
      error: 'CRON_SECRET not configured on Vercel',
      durationMs: Date.now() - startTime,
      type,
      ts,
    }
    res.status(500).json(body)
    return
  }

  if (!providedSecret || providedSecret !== expectedSecret) {
    // 鉴权失败：可能是攻击、可能是 Vercel 没注入 token、可能是配错了 secret
    console.warn('[cron/seo-push] unauthorized call', {
      remoteAddr: req.headers['x-forwarded-for'] || req.socket?.remoteAddress,
      hasAuth: Boolean(req.headers.authorization),
      hasXSecret: Boolean(req.headers['x-secret']),
    })
    const body: CronHandlerResponse = {
      success: false,
      triggered: false,
      error: 'unauthorized',
      durationMs: Date.now() - startTime,
      type,
      ts,
    }
    res.status(401).json(body)
    return
  }

  // ---------- 4. 转发到后端 Koa ----------
  const backendBaseUrl = process.env.BACKEND_BASE_URL || ''
  const backendSecret = process.env.SEO_PUSH_SECRET || expectedSecret
  // Fallback：若没单独配 SEO_PUSH_SECRET，复用 CRON_SECRET（同值即可）

  if (!backendBaseUrl) {
    console.error('[cron/seo-push] BACKEND_BASE_URL env not configured')
    const body: CronHandlerResponse = {
      success: false,
      triggered: false,
      error: 'BACKEND_BASE_URL not configured on Vercel',
      durationMs: Date.now() - startTime,
      type,
      ts,
    }
    res.status(500).json(body)
    return
  }

  // TODO(Phase 2): 后端 /api/seo/cron-trigger 接口契约（详见需求文档 §6.4）
  //
  //   请求方式: POST（也可接受 GET，但 POST 更标准）
  //   请求头:   X-Secret: <SEO_PUSH_SECRET>
  //            X-Cron-Type: <all | bing | indexnow | yandex | google_sitemap>
  //   Query 参数: ?type=<同上>（与 Header 二选一，便于 Vercel cron URL 直接拼）
  //   期望响应:
  //     {
  //       code: 0,
  //       success: true,
  //       msg: "cron 推送完成",
  //       data: {
  //         totalUrls: 256,
  //         engines: [
  //           { engine: "google_sitemap", ok: 1, fail: 0, durationMs: 234 },
  //           { engine: "bing", ok: 256, fail: 0, durationMs: 4521 },
  //           ...
  //         ],
  //         durationMs: 17866
  //       }
  //     }
  //
  //   错误码:
  //     40302  Cron 鉴权失败（X-Secret 缺失或不匹配）
  //     50003  推送过程中部分引擎失败（见 data.engines[].fail）
  //
  //   后端实现策略建议（Phase 2 时）：
  //     - 接收到 cron-trigger 后，先校验 X-Secret
  //     - 校验通过后，从 seo_url_list 表查询 is_active=1 的 URL
  //     - 按 type 参数分支：all=四引擎全跑；bing/indexnow/yandex=单引擎
  //     - 内部用 p-limit / p-queue 控制并发，写入 seo_push_log 表
  //     - 失败时通过飞书告警通道（详见 Phase 5）
  //     - 本接口**只做同步落库 + 写日志**，真正大 URL 量的异步推送走 Worker

  const backendUrl = `${backendBaseUrl.replace(/\/+$/, '')}/api/seo/cron-trigger?type=${encodeURIComponent(type)}`

  console.log('[cron/seo-push] triggering backend', {
    type,
    backendUrl,
    ts,
  })

  let backendRes: Response
  try {
    backendRes = await fetchWithTimeout(
      backendUrl,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Secret': backendSecret,
          'X-Cron-Type': type,
          'User-Agent': 'Vercel-Cron-SEO-Push/1.0',
        },
        // 空 body 也允许，type 通过 query / header 传
        body: JSON.stringify({}),
      },
      55_000, // 55s 超时（Hobby 计划 10s 限制，Pro 60s；保险起见 55s）
    )
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err)
    console.error('[cron/seo-push] backend fetch failed', { err: errMsg, type, ts })
    const body: CronHandlerResponse = {
      success: false,
      triggered: false,
      error: `backend unreachable: ${errMsg}`,
      durationMs: Date.now() - startTime,
      type,
      ts,
    }
    res.status(500).json(body)
    return
  }

  // ---------- 5. 解析后端响应 ----------
  let backendData: BackendCronResponse | null = null
  let rawText = ''
  try {
    rawText = await backendRes.text()
    backendData = rawText ? (JSON.parse(rawText) as BackendCronResponse) : null
  } catch (err) {
    console.error('[cron/seo-push] backend response not JSON', {
      status: backendRes.status,
      raw: rawText.slice(0, 500),
    })
    const body: CronHandlerResponse = {
      success: false,
      triggered: true,
      error: `backend returned non-JSON (status=${backendRes.status})`,
      durationMs: Date.now() - startTime,
      type,
      ts,
    }
    res.status(500).json(body)
    return
  }

  if (!backendRes.ok || !backendData || backendData.success !== true) {
    // 后端明确报错（如 40302 鉴权失败、50003 部分失败）
    console.error('[cron/seo-push] backend reported failure', {
      status: backendRes.status,
      code: backendData?.code,
      msg: backendData?.msg,
      type,
      ts,
    })
    const body: CronHandlerResponse = {
      success: false,
      triggered: true,
      summary: backendData?.data,
      error: backendData?.msg || `backend HTTP ${backendRes.status}`,
      durationMs: Date.now() - startTime,
      type,
      ts,
    }
    // 鉴权失败用 401，其他用 500
    const statusCode = backendData?.code === 40302 ? 401 : 500
    res.status(statusCode).json(body)
    return
  }

  // ---------- 6. 成功响应 ----------
  const body: CronHandlerResponse = {
    success: true,
    triggered: true,
    summary: backendData.data,
    durationMs: Date.now() - startTime,
    type,
    ts,
  }

  console.log('[cron/seo-push] cron triggered successfully', {
    type,
    totalUrls: backendData.data?.totalUrls,
    durationMs: body.durationMs,
    ts,
  })

  res.status(200).json(body)
}

// ============== 配置 ==============

/**
 * 显式声明运行时
 * Vercel 默认就是 nodejs18.x，但写出来更清晰，便于后续切 Edge Runtime
 */
export const config = {
  runtime: 'nodejs',
}