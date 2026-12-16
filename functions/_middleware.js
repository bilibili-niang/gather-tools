/**
 * Cloudflare Pages Function（全局中间件）——SEO 双域名改造（2026-11-20）
 *
 * 背景：www.fight4beauty.com（Vercel）与 zandian.fight4beauty.com（CF Pages）
 * 共用同一份构建产物，index.html 里的站点级 SEO 标签（canonical / og:url /
 * og:image / twitter:image）必须按请求 Host 区分，否则 zandian 站的 canonical
 * 指向 www，搜索引擎按 canonical 把权重合并到 www，zandian 无法独立收录。
 *
 * 为什么需要这个 Function：
 *   - vite 的 `transformIndexHtml` 拿不到请求 Host 头（ctx 只有 path/filename/
 *     server/bundle/chunk/originalUrl），build 产物是单一静态文件；
 *   - dev 阶段已由 frontApps/apps/admin/vite-plugin-seo-host.ts 按 Host 改写，
 *     但那只覆盖本地开发，生产静态产物无人改写。
 *
 * 本 Function 在边缘拦截 HTML 文档响应，按 Host 重写这 4 个标签。
 * 与 vite 插件共用同一套规则（RULES），改一处需两处同步。
 *
 * 注意：CF Pages 的 `/functions` 必须在**仓库根**（不能在静态产物目录里），
 * Git 集成按约定自动识别，无需额外配置。
 */

/** 站点对外域名（与后端 PUBLIC_BASE_URL / PUBLIC_BASE_URL_SECONDARY 同口径） */
const SITE_BASES = {
  'www.fight4beauty.com': 'https://www.fight4beauty.com',
  'zandian.fight4beauty.com': 'https://zandian.fight4beauty.com'
}

/** 未匹配 Host 时的回退站点（保持改造前行为：全部指向 www） */
const DEFAULT_SITE_BASE = SITE_BASES['www.fight4beauty.com']

/** Host → 站点根（剥端口与大小写差异） */
function resolveSiteBase(hostHeader) {
  const host = String(hostHeader || '').split(':')[0].trim().toLowerCase()
  return SITE_BASES[host] || DEFAULT_SITE_BASE
}

/**
 * 站点级标签的重写规则。
 *
 * ⚠️ 与 `frontApps/apps/admin/vite-plugin-seo-host.ts` 的 RULES **必须保持一致**——
 * dev 走 vite 插件，生产静态产物走本 Function 边缘改写，改任何一条必须两处同步，
 * 否则两站 canonical 行为不一致。
 * 只改属性值，不改标签结构。
 */
const RULES = [
  { pattern: /<link\b[^>]*\brel=["']canonical["'][^>]*>/i, attr: 'href', derive: (b) => `${b}/` },
  { pattern: /<meta\b[^>]*\bproperty=["']og:url["'][^>]*>/i, attr: 'content', derive: (b) => `${b}/` },
  { pattern: /<meta\b[^>]*\bproperty=["']og:image["'][^>]*>/i, attr: 'content', derive: (b) => `${b}/og-cover.png` },
  { pattern: /<meta\b[^>]*\bname=["']twitter:image["'][^>]*>/i, attr: 'content', derive: (b) => `${b}/og-cover.png` }
]

/** 按站点根重写 HTML 里的站点级 SEO 标签 */
function rewriteSeoTags(html, siteBase) {
  let out = html
  for (const rule of RULES) {
    const next = rule.derive(siteBase)
    out = out.replace(rule.pattern, (tag) => {
      const attrRe = new RegExp(`(\\b${rule.attr}\\s*=\\s*)(["'])[^"']*\\2`, 'i')
      if (!attrRe.test(tag)) return tag
      return tag.replace(attrRe, `$1$2${next}$2`)
    })
  }
  return out
}

/** 是否是需要改写的 HTML 文档响应 */
function isHtmlDocumentResponse(request, response) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return false
  const type = response.headers.get('content-type') || ''
  if (!type.includes('text/html')) return false
  const url = new URL(request.url)
  // 静态资源（有扩展名）不碰；无扩展名的是路由文档
  const path = url.pathname
  return path === '/' || !path.includes('.')
}

export async function onRequest(context) {
  const { request, next } = context

  // 只处理 GET/HEAD 的 HTML 文档请求
  const url = new URL(request.url)
  const path = url.pathname
  const isDocumentRequest =
    (request.method === 'GET' || request.method === 'HEAD') &&
    (path === '/' || !path.includes('.')) &&
    !path.startsWith('/@')

  if (!isDocumentRequest) return next()

  const response = await next()

  if (!isHtmlDocumentResponse(request, response)) return response

  const siteBase = resolveSiteBase(request.headers.get('host'))
  const html = await response.text()
  const rewritten = rewriteSeoTags(html, siteBase)

  if (rewritten === html) return response

  // 重建响应：去掉原 Content-Length（长度已变），保留其余头
  const headers = new Headers(response.headers)
  headers.delete('content-length')
  // HTML 不缓存，保证每站拿到自己那份（边缘/浏览器都不缓存）
  headers.set('cache-control', 'no-store, must-revalidate')

  return new Response(rewritten, {
    status: response.status,
    statusText: response.statusText,
    headers
  })
}
