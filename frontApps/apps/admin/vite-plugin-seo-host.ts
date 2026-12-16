/**
 * SEO 域名插件（2026-11-20，SEO 双域名推送与收录改造）
 *
 * 按请求 Host 把 index.html 里的站点级 SEO 标签重写为**当前站点**的绝对地址：
 *   - `<link rel="canonical">`
 *   - `<meta property="og:url">`
 *   - `<meta property="og:image">`
 *   - `<meta name="twitter:image">`
 *
 * 背景：index.html 原先硬编码 `https://www.fight4beauty.com/`，
 * 导致 zandian.fight4beauty.com 站的 canonical / og:url / 分享图全部指向 www——
 * 搜索引擎按 canonical 把权重合并到 www，zandian 站无法独立收录。
 *
 * 两站（www / zandian）共用同一份构建产物，故必须在**响应期**按 Host 区分，
 * 而非构建期硬编码。
 *
 * 实现要点（vite 5 限制）：
 *   - `transformIndexHtml` 的 ctx 只有 path/filename/server/bundle/chunk/originalUrl，
 *     **拿不到请求 Host 头**，无法在该钩子里按 Host 区分；
 *   - dev 走 `configureServer` 中间件：拦截 HTML 文档响应，改写后再交给下游；
 *   - build 产物是静态文件，无 Host 概念——部署方（Vercel / CF Pages）对 HTML
 *     设置 `Cache-Control: no-store`（见 vercel.json 与 public/_headers），
 *     边缘不缓存即可保证每站拿到自己那份。
 */
import type { Plugin } from 'vite'

/** 站点对外域名（与后端 PUBLIC_BASE_URL / PUBLIC_BASE_URL_SECONDARY 同口径） */
export const SITE_BASES: Record<string, string> = {
  'www.fight4beauty.com': 'https://www.fight4beauty.com',
  'zandian.fight4beauty.com': 'https://zandian.fight4beauty.com'
}

/** 未匹配 Host 时的回退站点（保持改造前行为：全部指向 www） */
const defaultSiteBase = SITE_BASES['www.fight4beauty.com']

/** Host → 站点根（剥端口与大小写差异；apex / 预览域名不在两站范围内，走回退） */
export const resolveSiteBase = (hostHeader: string | undefined): string => {
  const host = (hostHeader || '').split(':')[0].trim().toLowerCase()
  return SITE_BASES[host] ?? defaultSiteBase
}

/**
 * 站点级标签的重写规则。
 * 只改属性值，不改标签结构，prerender / SSG 不受影响。
 *
 * ⚠️ 与仓库根 `functions/_middleware.js`（Cloudflare Pages Function）的 RULES
 * **必须保持一致**——dev 走本插件，生产静态产物走 CF Function 边缘改写，
 * 改任何一条必须两处同步，否则两站 canonical 行为不一致。
 */
const RULES: Array<{
  /** 匹配标签的正则（含完整标签） */
  pattern: RegExp
  /** 被重写的属性名 */
  attr: 'href' | 'content'
  /** 由站点根推导新值 */
  derive: (base: string) => string
}> = [
  // canonical / og:url：站点根 + 首页路径
  { pattern: /<link\b[^>]*\brel=["']canonical["'][^>]*>/i, attr: 'href', derive: (b) => `${b}/` },
  { pattern: /<meta\b[^>]*\bproperty=["']og:url["'][^>]*>/i, attr: 'content', derive: (b) => `${b}/` },
  // og:image / twitter:image：站点根 + 图片路径（index.html 里是相对路径 /og-cover.png）
  { pattern: /<meta\b[^>]*\bproperty=["']og:image["'][^>]*>/i, attr: 'content', derive: (b) => `${b}/og-cover.png` },
  { pattern: /<meta\b[^>]*\bname=["']twitter:image["'][^>]*>/i, attr: 'content', derive: (b) => `${b}/og-cover.png` }
]

/**
 * 按站点根重写 HTML 里的站点级 SEO 标签。
 * 纯函数，供 dev 中间件与单测共用。
 */
export const rewriteSeoTags = (html: string, siteBase: string): string => {
  let out = html
  for (const rule of RULES) {
    const next = rule.derive(siteBase)
    out = out.replace(rule.pattern, (tag) => {
      // 只替换目标属性的值，保留标签其余部分（含其他属性与自闭合形态）
      const attrRe = new RegExp(`(\\b${rule.attr}\\s*=\\s*)(["'])[^"']*\\2`, 'i')
      if (!attrRe.test(tag)) return tag
      return tag.replace(attrRe, `$1$2${next}$2`)
    })
  }
  return out
}

/** dev 中间件：是否是需要改写的 HTML 文档请求（GET/HEAD + 无扩展名路径） */
const isHtmlDocumentRequest = (method: string | undefined, url: string): boolean => {
  if (method !== 'GET' && method !== 'HEAD') return false
  if (url.startsWith('/@') || url.startsWith('/node_modules')) return false
  const path = url.split('?')[0]
  // 有扩展名的是静态资源（.js/.css/.png…），无扩展名的是路由文档
  return path === '/' || !path.includes('.')
}

/** vite 插件：dev 按请求 Host 重写 index.html */
export const seoHost = (): Plugin => ({
  name: 'seo-host',
  configureServer(server) {
    // 挂在最前：vite 内部 HTML 中间件后续会读 res 内容，此处先拦下改写
    server.middlewares.use((req, res, next) => {
      if (!isHtmlDocumentRequest(req.method, req.url || '')) return next()

      const siteBase = resolveSiteBase(req.headers.host)
      const chunks: Buffer[] = []
      const originalWrite = res.write.bind(res)
      const originalEnd = res.end.bind(res)
      let ended = false

      res.write = ((chunk?: unknown, ...rest: unknown[]) => {
        if (chunk !== undefined && chunk !== null) chunks.push(Buffer.from(chunk as never))
        return true
      }) as typeof res.write

      res.end = ((chunk?: unknown, ...rest: unknown[]) => {
        if (ended) return res
        ended = true
        if (chunk !== undefined && chunk !== null) chunks.push(Buffer.from(chunk as never))
        if (res.statusCode !== 200 || !String(res.getHeader('content-type') || '').includes('text/html')) {
          // 非 HTML 文档（如 JSON 404、重定向）原样透传
          const buf = chunks.length ? Buffer.concat(chunks) : undefined
          return buf ? originalEnd(buf) : originalEnd()
        }
        const html = Buffer.concat(chunks).toString('utf8')
        const rewritten = rewriteSeoTags(html, siteBase)
        if (rewritten === html) return originalEnd(Buffer.concat(chunks))
        const out = Buffer.from(rewritten, 'utf8')
        res.setHeader('Content-Length', String(out.length))
        return originalEnd(out)
      }) as typeof res.end

      next()
    })
  }
})

export default seoHost
