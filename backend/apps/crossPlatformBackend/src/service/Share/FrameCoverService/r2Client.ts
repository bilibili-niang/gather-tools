/**
 * R2 对象存储直传客户端（S3 兼容 API + AWS SigV4 手写签名，2026-12-12）
 *
 * 用途：短剧封面截帧富化——后端把 jpg 直接 PUT 到 CF R2 桶 `cloudestroage`，
 * 展示走 CF 自定义域 `img.fight4beauty.com`（Worker `poster-proxy` 放行 `affordable-drama/` 前缀）。
 *
 * 为什么手写 SigV4 而不引入 aws-sdk：
 * - 后端当前无任何 AWS/R2 依赖，加包需生产容器 pnpm install（webhook 部署链路多一层风险）；
 * - R2 只用到 PUT/DELETE/LIST 三个标准 S3 操作，Node 内置 crypto 即可实现，代码可控可测；
 * - 连通性已实测：首尔新机 → R2 S3 端点 5/5 通、0.05~0.17s（见 .docs/12-12/短剧封面截帧富化方案.md §3.5）。
 *
 * 凭据：R2_ACCOUNT_ID / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY 从 env 读，只落生产 .env.production。
 * 桶/区域固定：bucket=cloudestroage，region=auto（R2 固定值）。
 * key 规范：affordable-drama/<shareId>/<fid>-<frameSec>s.jpg（见方案 §3.4）。
 */
import { createHash, createHmac } from 'node:crypto'

const ACCOUNT_ID = (process.env.R2_ACCOUNT_ID || '').trim()
const ACCESS_KEY_ID = (process.env.R2_ACCESS_KEY_ID || '').trim()
const SECRET_ACCESS_KEY = (process.env.R2_SECRET_ACCESS_KEY || '').trim()
const BUCKET = 'cloudestroage'
const REGION = 'auto'
const SERVICE = 's3'
/** S3 端点（SigV4 用 host 参与签名，展示另走 img 自定义域，两者解耦） */
const ENDPOINT = `https://${ACCOUNT_ID}.r2.cloudflarestorage.com`
/** 展示域名：Worker poster-proxy 绑定；封面 key 拼此域得完整 URL，前端 tmdbImageUrl 对 http 开头原样透传 */
export const R2_PUBLIC_BASE = 'https://img.fight4beauty.com'

/** 凭据是否齐全（启动/任务入口处校验，缺失时给出明确指引而非运行时 403） */
export function isR2Configured(): boolean {
  return Boolean(ACCOUNT_ID && ACCESS_KEY_ID && SECRET_ACCESS_KEY)
}

function assertConfigured(): void {
  if (!isR2Configured()) {
    throw new Error('R2 凭据未配置：需 R2_ACCOUNT_ID / R2_ACCESS_KEY_ID / R2_SECRET_ACCESS_KEY（生产 .env.production）')
  }
}

/** 完整展示 URL（存库用） */
export function coverPublicUrl(key: string): string {
  return `${R2_PUBLIC_BASE}/${key.replace(/^\/+/, '')}`
}

/** 封面对象 key 规范（幂等：同 shareId+fid+帧秒 = 同 key，覆盖写） */
export function coverObjectKey(shareId: string, fid: string, frameSec: number): string {
  return `affordable-drama/${shareId}/${fid}-${frameSec}s.jpg`
}

// ---- AWS SigV4 ----

function sha256Hex(data: string | Buffer): string {
  return createHash('sha256').update(data).digest('hex')
}

function hmac(key: Buffer | string, data: string): Buffer {
  return createHmac('sha256', key).update(data, 'utf8').digest()
}

function getSigningKey(secret: string, dateStamp: string): Buffer {
  const kDate = hmac(`AWS4${secret}`, dateStamp)
  const kRegion = hmac(kDate, REGION)
  const kService = hmac(kRegion, SERVICE)
  return hmac(kService, 'aws4_request')
}

interface SignedRequest {
  method: 'PUT' | 'DELETE' | 'GET' | 'HEAD'
  key: string
  body?: Buffer
  query?: Record<string, string>
  contentType?: string
}

/**
 * 生成一个 SigV4 签名的 fetch 请求。
 * payload hash 用真实 body 的 sha256（PUT jpg）/ 空串 hash（GET/DELETE）——
 * R2 校验严格，不用 UNSIGNED-PAYLOAD 以免个别路径 403。
 */
function buildSignedFetch(req: SignedRequest): { url: string; headers: Record<string, string> } {
  assertConfigured()
  const now = new Date()
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '') // YYYYMMDDTHHMMSSZ
  const dateStamp = amzDate.slice(0, 8)
  const host = `${ACCOUNT_ID}.r2.cloudflarestorage.com`
  const payloadHash = req.body ? sha256Hex(req.body) : sha256Hex('')

  const query: Record<string, string> = { ...(req.query || {}) }
  const canonicalQuery = Object.keys(query)
    .sort()
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(query[k])}`)
    .join('&')

  const headers: Record<string, string> = {
    host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    ...(req.contentType ? { 'content-type': req.contentType } : {})
  }
  const signedHeaderNames = Object.keys(headers).sort()
  const canonicalHeaders = signedHeaderNames.map((k) => `${k}:${String(headers[k]).trim()}\n`).join('')
  const signedHeaders = signedHeaderNames.join(';')

  const canonicalRequest = [
    req.method,
    `/${BUCKET}/${req.key}`,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash
  ].join('\n')

  const scope = `${dateStamp}/${REGION}/${SERVICE}/aws4_request`
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonicalRequest)].join('\n')
  const signature = createHmac('sha256', getSigningKey(SECRET_ACCESS_KEY, dateStamp))
    .update(stringToSign, 'utf8')
    .digest('hex')
  headers.Authorization = `AWS4-HMAC-SHA256 Credential=${ACCESS_KEY_ID}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`

  const qs = canonicalQuery ? `?${canonicalQuery}` : ''
  return { url: `${ENDPOINT}/${BUCKET}/${req.key}${qs}`, headers }
}

/** PUT 一个 jpg 对象到 R2 */
export async function putCoverObject(key: string, jpg: Buffer): Promise<void> {
  const { url, headers } = buildSignedFetch({ method: 'PUT', key, body: jpg, contentType: 'image/jpeg' })
  const res = await fetch(url, { method: 'PUT', headers, body: new Uint8Array(jpg), signal: AbortSignal.timeout(30_000) })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    throw new Error(`R2 PUT 失败 key=${key} HTTP ${res.status}: ${text.slice(0, 200)}`)
  }
}

/** DELETE 一个对象（封面重做/下架回滚用） */
export async function deleteCoverObject(key: string): Promise<void> {
  const { url, headers } = buildSignedFetch({ method: 'DELETE', key })
  const res = await fetch(url, { method: 'DELETE', headers, signal: AbortSignal.timeout(30_000) })
  // 404 视为幂等成功（对象本就不存在）
  if (!res.ok && res.status !== 404) {
    const text = await res.text().catch(() => '')
    throw new Error(`R2 DELETE 失败 key=${key} HTTP ${res.status}: ${text.slice(0, 200)}`)
  }
}

/** HEAD 判断对象是否存在（幂等跳过已生成封面）。签名方法必须与实际请求方法一致（HEAD），
 *  否则 R2 返回 SignatureDoesNotMatch / 403——首次实现误用 GET 签名发 HEAD 请求踩坑。 */
export async function coverObjectExists(key: string): Promise<boolean> {
  const { url, headers } = buildSignedFetch({ method: 'HEAD', key, query: undefined })
  const res = await fetch(url, { method: 'HEAD', headers, signal: AbortSignal.timeout(20_000) })
  if (res.ok) return true
  if (res.status === 404) return false
  // HEAD 在个别兼容实现上返回 405，回退 GET 探测（只读，不取 body 之外的内容）
  if (res.status === 405) {
    const r2 = await fetch(url, { method: 'GET', headers, signal: AbortSignal.timeout(20_000) })
    if (r2.ok) { await r2.body?.cancel().catch(() => {}); return true }
    if (r2.status === 404) return false
  }
  const text = await res.text().catch(() => '')
  throw new Error(`R2 HEAD 异常 key=${key} HTTP ${res.status}: ${text.slice(0, 200)}`)
}

/** 列出前缀下的对象 key（盘点孤儿/批量删用；R2 S3 ListObjectsV2） */
export async function listCoverObjects(prefix: string): Promise<string[]> {
  const keys: string[] = []
  let continuation: string | undefined
  do {
    const query: Record<string, string> = { 'list-type': '2', prefix, 'max-keys': '1000' }
    if (continuation) query['continuation-token'] = continuation
    const { url, headers } = buildSignedFetch({ method: 'GET', key: '', query })
    // list 请求路径是桶根 `/bucket?`，buildSignedFetch 拼出 `/bucket/?`，R2 接受尾斜杠
    const res = await fetch(url, { method: 'GET', headers, signal: AbortSignal.timeout(30_000) })
    if (!res.ok) {
      const text = await res.text().catch(() => '')
      throw new Error(`R2 LIST 失败 prefix=${prefix} HTTP ${res.status}: ${text.slice(0, 200)}`)
    }
    const xml = await res.text()
    const contents = [...xml.matchAll(/<Key>([^<]+)<\/Key>/g)].map((m) => m[1])
    keys.push(...contents)
    const truncated = /<IsTruncated>true<\/IsTruncated>/.test(xml)
    const token = xml.match(/<NextContinuationToken>([^<]+)<\/NextContinuationToken>/)?.[1]
    continuation = truncated && token ? token : undefined
  } while (continuation)
  return keys
}
