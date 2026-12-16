/**
 * HTTP 抓取公共工具（2026-09-04 工程化收敛 P2）
 *
 * 收敛全链路手写的 fetch+超时样板（原 11 处：6 个搜索 provider、网页解析器×2、
 * 网盘探测器×2、链接检测器）、UA 常量（原 6 份两个版本）、编码检测/标题提取
 * （原 3 份逐行复制）。PanCrawl 与 Share/LinkCheck 共用。
 */

/** 统一桌面 UA（全链路单一版本；对外表现一致，降低反爬指纹分裂） */
export const DESKTOP_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'

/** 网页抓取默认请求头（identity 规避 undici 对压缩响应的解压失败，同 panLinkChecker 实测结论） */
export const HTML_FETCH_HEADERS: Record<string, string> = {
  'user-agent': DESKTOP_UA,
  accept: 'text/html,application/xhtml+xml',
  'accept-language': 'zh-CN,zh;q=0.8',
  'accept-encoding': 'identity'
}

/** 搜索接口限流错误（类型化 429：原来靠错误信息含 "429" 字符串判定，provider 改文案即静默失效） */
export class RateLimitError extends Error {
  /** 触发限流的提供方标识（日志排查用） */
  readonly provider: string
  constructor(provider: string, detail = '') {
    super(detail ? `${provider} 接口限流(429)${detail ? `：${detail}` : ''}` : `${provider} 接口限流(429)`)
    this.name = 'RateLimitError'
    this.provider = provider
  }
}

/**
 * 带超时的任意请求（纯超时包装，不注入默认头；JSON API/自定义头场景用）
 * 失败原样抛出，降级策略由调用方决定
 */
export async function requestWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  fetchImpl: typeof fetch = fetch
): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

/**
 * 带超时的网页 GET（redirect 跟随 + 统一 HTML 头；init.headers 可覆盖默认头）
 * 失败由调用方决定降级策略（本模块不吞错）
 */
export async function fetchWithTimeout(
  url: string,
  timeoutMs: number,
  init: RequestInit = {},
  fetchImpl: typeof fetch = fetch
): Promise<Response> {
  return requestWithTimeout(
    url,
    {
      redirect: 'follow',
      ...init,
      headers: { ...HTML_FETCH_HEADERS, ...(init.headers as Record<string, string> | undefined) }
    },
    timeoutMs,
    fetchImpl
  )
}

/** 检测响应 charset（Content-Type header 优先，回落前 2KB 内 meta 标签），统一小写；默认 utf-8 */
export function detectCharset(contentType: string | null, buf: Uint8Array): string {
  const fromHeader = contentType?.match(/charset=([\w-]+)/i)?.[1]
  if (fromHeader) return fromHeader.toLowerCase()
  const head = new TextDecoder('utf-8', { fatal: false }).decode(buf.slice(0, 2048))
  const fromMeta =
    head.match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1] || head.match(/charset=([\w-]+)/i)?.[1]
  return (fromMeta || 'utf-8').toLowerCase()
}

/** 按 charset 解码响应体（解码失败回落 utf-8） */
export function decodeBody(buf: Uint8Array, charset: string): string {
  try {
    return new TextDecoder(charset, { fatal: false }).decode(buf)
  } catch {
    return new TextDecoder('utf-8', { fatal: false }).decode(buf)
  }
}

/** 从 HTML <title> 提取页面标题（截 200 字符，压缩空白） */
export function extractHtmlTitle(html: string): string {
  const m = html.match(/<title[^>]*>([^<]{1,200})<\/title>/i)
  return m ? m[1].replace(/\s+/g, ' ').trim() : ''
}
