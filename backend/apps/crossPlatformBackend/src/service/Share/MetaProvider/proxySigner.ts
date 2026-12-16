/**
 * 反代 HMAC 验签工具（AI 资源类型清洗 §5.4 加固，2026-09-21）
 *
 * 反代 Worker（gbooks-proxy / rawg-proxy / bgm-proxy）只接受带 X-Proxy-Timestamp +
 * X-Proxy-Signature 头的请求；裸请求 401。Provider 端在请求反代前自动计算签名。
 *
 * 设计原则：
 *   - 单一密钥源：cron_config `proxy_secret`（hex 64 字符，CLAUDE.md §6 零兜底）
 *   - 密钥不落 .env、不进 providers 表、不写入日志
 *   - 反代域名识别：`hostname.endsWith('.fight4beauty.com')`（新加反代无需改这里）
 *   - 走反代但 cron_config 缺 secret：抛明确 BusinessError，提示去 CF Dashboard 配
 *   - 走官方域名：维持现状，不签名（兼容存量本地直连 / 未切反代场景）
 *
 * 签名串：`${method}|${path}|${sortedQuery}|${ts}`
 *   - method: HTTP method 大写（GET/POST/...）
 *   - path: req.path（如 /v0/subjects/123，不含 host、不含 query）
 *   - sortedQuery: URLSearchParams 按 key 升序后 key=value&key=value 拼接（与 Worker 端排序一致）
 *   - ts: Unix 毫秒时间戳字符串
 *   - POST/PUT body 不签——TLS 已保证 body 不被第三方篡改，Worker 端必须**原样转发 body**
 *     才能保留反代透传语义；签名只防"裸域名探测 + 合法 provider 身份识别"，不防 body 篡改
 *
 * 配套 Worker 端验签脚本：.docs/09-21/反代HMAC验签Worker脚本.md
 */
import { createHmac } from 'node:crypto'
import { BusinessError } from '@behind/utils'
import CronConfigRepository from '@/repository/CronConfigRepository'
import { warn } from '@/config/log4j'

const CONFIG_KEY = 'proxy_secret'
const CONFIG_CACHE_TTL_MS = 5 * 60 * 1000
/** 反代域名后缀（CLAUDE.md §0 fight4beauty.com 品牌锁定） */
const REVERSE_PROXY_SUFFIX = '.fight4beauty.com'
/** 签名时间窗口：±5 分钟（防重放 + 容忍两端时钟漂移） */
const SIGNATURE_WINDOW_MS = 5 * 60 * 1000

const configRepo = new CronConfigRepository()
let secretCache: { value: string | null; at: number } | null = null

/**
 * 读取 cron_config `proxy_secret`（hex 字符串）。未配置返回 null。
 * 5min 内存缓存（与现有 provider 的 hostCache 同模式）。
 */
export async function resolveProxySecret(): Promise<string | null> {
  if (secretCache && Date.now() - secretCache.at < CONFIG_CACHE_TTL_MS) return secretCache.value
  try {
    const raw = await configRepo.getJson<string | { value?: string }>(CONFIG_KEY, '' as unknown as string)
    // 兼容两种历史落库形态：纯字符串 / { value } 包裹（早期 set-proxy-config 早期版本可能用过）
    const v = typeof raw === 'string' ? raw : raw?.value
    secretCache = { value: v || null, at: Date.now() }
    return secretCache.value
  } catch (e) {
    // 区分「DB 查询失败」与「真的未配置」；只记错误原因，绝不打印 secret（方案 §1.3 低优先级项）
    warn(`[proxySigner] 读取 cron_config ${CONFIG_KEY} 失败: ${(e as Error)?.message?.slice(0, 120) || String(e).slice(0, 120)}`)
    secretCache = { value: null, at: Date.now() }
    return null
  }
}

/** 进程内清空缓存（运维脚本/密钥轮换后调用，测试也用） */
export function clearProxySecretCache(): void {
  secretCache = null
}

/** 判断 host 是否反代域名（基于 hostname 后缀，不硬编码子域） */
export function isReverseProxyHost(host: string): boolean {
  // host 可能是 'https://x.com' 或 'https://x.com:443/'，取 hostname 部分
  let hostname = ''
  try {
    hostname = new URL(host).hostname
  } catch {
    return false
  }
  return hostname.endsWith(REVERSE_PROXY_SUFFIX)
}

/** 把 URLSearchParams 按 key 升序拼成 key=value&key=value（不做 URL 编码） */
function sortedQueryString(query: URLSearchParams | Record<string, string>): string {
  const params = query instanceof URLSearchParams
    ? Array.from(query.entries())
    : Object.entries(query)
  return params
    .slice()
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('&')
}

/**
 * 计算 HMAC-SHA256 签名（hex 编码）。测试友好：纯函数，secret 显式传入。
 * Worker 端 .docs/09-21/反代HMAC验签Worker脚本.md 用同算法验证。
 */
export function computeSignature(
  secret: string,
  method: string,
  path: string,
  sortedQuery: string,
  tsMs: number
): string {
  return createHmac('sha256', secret)
    .update(`${method.toUpperCase()}|${path}|${sortedQuery}|${tsMs}`)
    .digest('hex')
}

/**
 * 生成带签名的反代请求头。host 非反代域名时返回空 headers（不签名原样转发）。
 * host 是反代但 proxy_secret 未配：抛 BusinessError（500：provider 未完成密钥配置）。
 */
export async function buildSignedHeaders(
  method: string,
  host: string,
  path: string,
  query: URLSearchParams | Record<string, string>
): Promise<Record<string, string>> {
  if (!isReverseProxyHost(host)) return {}
  const secret = await resolveProxySecret()
  if (!secret) {
    throw new BusinessError(
      '反代 HMAC 密钥未配置：cron_config `proxy_secret` 缺失。请到 Cloudflare Dashboard 给反代 Worker ' +
        '（gbooks-proxy/rawg-proxy/bgm-proxy）的 Vars 注入 PROXY_SECRET，并在 cron_config 表写入相同密钥 ' +
        '（set-proxy-config.mts 已支持）。',
      500
    )
  }
  const ts = Date.now()
  const sortedQuery = sortedQueryString(query)
  const signature = computeSignature(secret, method, path, sortedQuery, ts)
  return {
    'X-Proxy-Timestamp': String(ts),
    'X-Proxy-Signature': signature
  }
}

/** 给测试/文档用的常量导出（避免外部硬编码） */
export const SIGNATURE_HEADERS = ['X-Proxy-Timestamp', 'X-Proxy-Signature'] as const
export { SIGNATURE_WINDOW_MS }