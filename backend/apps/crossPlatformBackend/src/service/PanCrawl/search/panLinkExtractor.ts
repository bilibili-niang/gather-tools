import { createHash } from 'node:crypto'
import { detectPlatform, type SharePlatform } from '@/config/shareEnums'
import type { PanLinkCandidate, SearchResult } from './types'

const PAN_URL = /https?:\/\/[^\s<>"']+/gi

/**
 * 网盘分享链接正则匹配规则
 * 只有匹配到有效的分享链接才写入数据库
 */
const PAN_SHARE_PATTERNS: Record<string, RegExp> = {
  // 阿里云盘：https://www.alipan.com/s/xxxxxx（至少6位字符）
  ALIYUN: /^https?:\/\/(?:www\.)?(?:aliyundrive|alipan)\.com\/s\/[a-zA-Z0-9_-]{6,}/,
  // 夸克网盘：https://pan.quark.cn/s/xxxxxx
  QUARK: /^https?:\/\/pan\.quark\.cn\/s\/[a-zA-Z0-9_-]{6,}/,
  // 百度网盘：https://pan.baidu.com/s/xxxxxx
  BAIDU: /^https?:\/\/pan\.baidu\.com\/s\/[a-zA-Z0-9_-]{6,}/,
  // 115网盘：https://115.com/s/xxxxxx 或分享短链 https://u.115.com/file/xxxxxx
  PAN_115: /^https?:\/\/(?:www\.)?(?:u\.)?115\.com\/(?:s|file)\/[a-zA-Z0-9_-]{6,}/,
  // 123网盘：https://www.123pan.com/s/xxxxxx
  PAN_123: /^https?:\/\/(?:www\.)?123pan\.com\/s\/[a-zA-Z0-9_-]{6,}/,
  // 蓝奏云：https://lanzou.com/xxxxxx
  LANZOU: /^https?:\/\/lanzou[a-z]*\.com\/[a-zA-Z0-9_-]{6,}/
}

/**
 * 验证 URL 是否为有效的网盘分享链接
 * @param url 待验证的 URL
 * @returns 是否为有效链接
 */
export function isValidPanShareUrl(url: string): boolean {
  if (!url) return false

  // 检查是否匹配任一网盘平台的分享链接格式
  for (const [_platform, pattern] of Object.entries(PAN_SHARE_PATTERNS)) {
    if (pattern.test(url)) return true
  }

  return false
}

/**
 * 获取 URL 匹配的网盘平台
 * @param url URL
 * @returns 平台名称，如果不匹配返回 null
 */
export function getMatchedPlatform(url: string): string | null {
  if (!url) return null

  for (const [_platform, pattern] of Object.entries(PAN_SHARE_PATTERNS)) {
    if (pattern.test(url)) return _platform
  }

  return null
}

/** 带原文位置的 URL 候选：index 供正文配对提码定位上下文窗 */
interface TextUrlMatch {
  value: string
  index: number
}

const collectTextUrls = (text: string): TextUrlMatch[] => {
  const urls: TextUrlMatch[] = []
  const matcher = new RegExp(PAN_URL.source, 'gi')
  let match: RegExpExecArray | null
  while ((match = matcher.exec(text))) urls.push({ value: match[0], index: match.index })
  return urls
}

/**
 * 截断 markdown 链接尾巴：二级解析的 snippet 为 markdown 正文，
 * [描述](https://...) 形式会把 "](https://..." 一起吃进 URL（] ( 不在通用 URL 排除集），
 * 真实网盘链接中不含 "]("，出现即截断
 */
export const stripMarkdownUrlTail = (value: string): string => {
  const idx = value.indexOf('](')
  return idx >= 0 ? value.slice(0, idx) : value
}

/**
 * 截断"正文拼接链"：page_html 提链会把"百度：https://pan.baidu.com/..."这类
 * 多链接混排正文连成一条 URL（如 quark.cn/s/xxx%E7%99%BE%E5%BA%A6%EF%BC%9Ahttps://pan.baidu.com/...）。
 * URL 编解码后若含网盘域名/中文冒号分隔的第二个 http，说明首段之后全是残渣，截到首段结束。
 */
export const stripConcatUrlTail = (value: string): string => {
  let decoded = value
  try { decoded = decodeURIComponent(value) } catch { /* 保留原样 */ }
  // 第二个 http 出现点（跳过开头的 http://|https://）
  const secondHttp = decoded.indexOf('http', 8)
  // 2026-12-09 补充：中文标点分句残渣（",115："、"；夸克网盘链接为" 等）也整段截掉——
  // 这类尾巴会被 URL 保留进 path，既污染展示，又让 extractCode 误取别站提取码
  // （生产 9 条阿里分享因此报 InvalidResource.SharePwd）
  const cjkPunct = decoded.slice(8).search(/[，；：。、！？（）【】\u3000]/)
  const cutAt = secondHttp > 8 ? secondHttp : (cjkPunct >= 0 ? cjkPunct + 8 : -1)
  if (cutAt > 8) {
    // 按解码比例映射回原串位置（百分号编码使两串长度不等），再剥尾部编码残渣
    const cutRaw = Math.round(cutAt * (value.length / decoded.length))
    return value.slice(0, cutRaw).replace(/%[0-9A-Fa-f]{0,2}$/, '')
  }
  return value
}

/**
 * 论坛防跳转链接剥离：
 * 部分论坛（Discuz 等）把外链包成 https://deadlink.xxx.com/u.115.com/file/yyy 形式，
 * 真实网盘链接嵌在 path 首段。检测到网盘域名嵌套时重组为真实链接，否则原样返回。
 */
const NESTED_PAN_URL =
  /^https?:\/\/[^/]+\/(?:https?:\/\/)?((?:u\.)?115\.com|pan\.quark\.cn|(?:www\.)?alipan\.com|(?:www\.)?aliyundrive\.com|pan\.baidu\.com|(?:www\.)?123pan\.com|lanzou[a-z]*\.com)(\/[^\s<>"']*)/i

export const unwrapNestedPanUrl = (value: string): string => {
  const match = value.trim().match(NESTED_PAN_URL)
  if (!match) return value
  return `https://${match[1]}${match[2]}`
}

/**
 * 从 URL query 中提取常见提取码（pwd / p / password / code）
 * 大小写不敏感；返回首个匹配值
 */
export const extractExtractCodeFromUrl = (value: string): string | null => {
  try {
    const url = new URL(value.trim())
    const candidates = ['pwd', 'p', 'password', 'code']
    for (const key of candidates) {
      const v = url.searchParams.get(key)
      if (v && v.trim()) return v.trim()
    }
    return null
  } catch {
    return null
  }
}

/** 正文配对提码窗半径：码与盘链分离书写（「链接：… 提取码：ab12」）的常见距离上限，与找回 demo 对齐 */
const CODE_CONTEXT_RADIUS = 220

/** 码在链接之前的得分惩罚：「提取码：xx 链接：…」是少数写法，与链接后等距时让位 */
const CODE_BEFORE_PENALTY = 40
/** 与盘链不同行的得分惩罚：行结构是码归属的最强信号，跨行码仅在同行无码时兜底 */
const CODE_CROSS_LINE_PENALTY = 100

/** 正文提码模式：中文写法（提取码/访问码/取件码/密码）+ query 写法（pwd=）；码为 4~8 位字母数字 */
const BODY_CODE_PATTERNS: RegExp[] = [
  /(?:提取码|访问码|取件码|密\s*码)[：:=\s]*([0-9a-zA-Z]{4,8})(?![0-9a-zA-Z])/gi,
  /[?&]pwd=([0-9a-zA-Z]{4,8})(?![0-9a-zA-Z])/gi
]

/**
 * 正文配对提码：在原文 text 中 URL 出现位置前后 220 字符窗内找提取码。
 * 聚合页多资源混排时防串码，按得分取最优：
 * 距离近者优先；同行码优先（跨行 +100）；码在链接后优先（码在前 +40，
 * 「链接… 提取码：xx」是主流书写顺序）。仅用于 query 提码失败时的兜底；无命中返回 null
 */
export const extractCodeAroundIndex = (text: string, index: number, urlLength: number): string | null => {
  const start = Math.max(0, index - CODE_CONTEXT_RADIUS)
  const end = Math.min(text.length, index + urlLength + CODE_CONTEXT_RADIUS)
  const window = text.slice(start, end)
  const urlPos = index - start
  const urlEndPos = urlPos + urlLength
  let best: { code: string; score: number } | null = null
  for (const pattern of BODY_CODE_PATTERNS) {
    pattern.lastIndex = 0
    let m: RegExpExecArray | null
    while ((m = pattern.exec(window))) {
      const codePos = m.index + m[0].indexOf(m[1])
      const between = codePos < urlPos ? window.slice(codePos, urlPos) : window.slice(urlEndPos, codePos)
      const distance = Math.abs(codePos - (codePos < urlPos ? urlPos : urlEndPos))
      const score = distance
        + (codePos < urlPos ? CODE_BEFORE_PENALTY : 0)
        + (between.includes('\n') ? CODE_CROSS_LINE_PENALTY : 0)
      if (!best || score < best.score) best = { code: m[1], score }
    }
  }
  return best?.code ?? null
}

/**
 * 规范化网盘分享 URL：
 * 1. 去除尾部标点
 * 2. 解析失败 / 非 http(s) 返回 null
 * 3. 强制使用 https
 * 4. 剥离 hash 与全部 query 参数（提取码由调用方先取走，避免误丢）
 * 5. 强制根域（去除 pathname 末尾 /）
 *
 * 返回规范化后的字符串。配合 getUrlHash 使用，可保证"同一资源不同 query 变体"映射到同一 hash
 */
export const normalizePanUrl = (value: string): string | null => {
  try {
    const url = new URL(value.trim().replace(/[),.;!?]+$/g, ''))
    if (!['http:', 'https:'].includes(url.protocol)) return null
    url.protocol = 'https:'
    url.hash = ''
    // 清除全部 query：调用方应在传入前通过 extractExtractCodeFromUrl 取走 pwd
    const keys: string[] = []
    url.searchParams.forEach((_, k) => keys.push(k))
    for (const k of keys) url.searchParams.delete(k)
    let path = url.pathname
    if (path.length > 1 && path.endsWith('/')) path = path.replace(/\/+$/, '')
    url.pathname = path
    return url.toString()
  } catch {
    return null
  }
}

export const extractPanLinks = (results: SearchResult[]): PanLinkCandidate[] => {
  const seen = new Set<string>()
  const links: PanLinkCandidate[] = []

  for (const result of results) {
    const titleSnippet = `${result.title} ${result.snippet}`
    const pageHtml = result.pageHtml ?? ''
    const candidates = [
      { value: result.url, source: 'search_url' as const, text: null, index: 0, rawLength: 0 },
      ...collectTextUrls(titleSnippet).map(c => ({ value: c.value, source: 'search_text' as const, text: titleSnippet, index: c.index, rawLength: c.value.length })),
      ...collectTextUrls(pageHtml).map(c => ({ value: c.value, source: 'page_html' as const, text: pageHtml, index: c.index, rawLength: c.value.length }))
    ]

    for (const candidate of candidates) {
      const normalized = normalizePanUrl(unwrapNestedPanUrl(stripMarkdownUrlTail(stripConcatUrlTail(candidate.value))))
      if (!normalized || seen.has(normalized)) continue

      // 验证是否为有效的网盘分享链接
      if (!isValidPanShareUrl(normalized)) continue

      const platform = detectPlatform(normalized)
      seen.add(normalized)
      // 提取码清洗：真实提取码 4~8 位字母数字；markdown 正文拼进 URL 的残渣
      // （如 pwd=2036](https://pan.ba…）取首个合法段，取不到整条丢弃
      const rawCode = extractExtractCodeFromUrl(candidate.value)
      const validCode = rawCode?.match(/[a-zA-Z0-9]{4,8}/)?.[0] ?? null
      // 正文配对兜底：仅百度（其余在爬平台免码或有独立取件机制），
      // query 无码时在原文中就近找「提取码：xxxx」形态——2026-09-08 根因修复，
      // 此前正文形态的码完全不解析，是存量 31 条百度缺码的主因
      const bodyCode = !validCode && platform === 'BAIDU' && candidate.text
        ? extractCodeAroundIndex(candidate.text, candidate.index, candidate.rawLength)
        : null
      links.push({
        url: normalized,
        extractCode: validCode ?? bodyCode,
        source: candidate.source,
        searchTitle: result.title
      })
    }
  }

  return links
}

export const getPanPlatform = (url: string): SharePlatform => detectPlatform(url)
export const getUrlHash = (url: string) => createHash('sha256').update(url).digest('hex')
