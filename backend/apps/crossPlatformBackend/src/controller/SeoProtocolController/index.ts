import { Context } from 'koa'
import { routeConfig } from 'koa-swagger-decorator'
import { resolveSiteBaseForHost } from '@/service/Share/SeoSitemapService'

/**
 * 后台/非公开页面前缀（2026-11-20 收录优化③）。
 *
 * 这些页面路由守卫已打 `noindex, follow`，但 robots 不拦时爬虫仍会消耗配额去抓
 * （抓到后才发现 noindex，等于白跑一趟）。显式 Disallow 让爬虫直接跳过，
 * 把配额留给真正要收录的 C 端页。
 *
 * 口径：只 Disallow「需要登录才能看到内容」的后台域与测试页；
 * C 端公开页（/landing /share/* /tools /weather /history /holiday /car3d
 * /quiz /ai-quiz /blog（文章详情）等）全部保持可抓。
 * 改此列表须同步核对 views/ 目录结构，新增后台顶级域时补一行。
 */
const DISALLOW_PREFIXES = [
  '/admin', // 资源运营（含 share/items、share/list、shareHealth 等）
  '/permission', // 权限管理
  '/setting', // 系统设置
  '/workflow', // 工作流编排
  '/decoration', // 页面装修
  '/market', // 市场情报（后台）
  '/home/login', // 登录页
  '/test', // 组件测试页
  '/demo' // 演示页
]

/**
 * SEO 协议端点 Controller（公开访问，不需要鉴权）
 *
 * 仅负责：HTTP GET /robots.txt
 * （sitemap.xml 已移交 Share/SeoSitemapController——完整实现含静态页+资源详情页+cron_config 快照；
 *   旧 resume 版实现受 RESUME_PUBLIC_V2_ENABLED 门控在生产恒 404，且 robots 声明的地址解析到它导致 sitemap 全链路 404，已删除）
 *
 * 安全策略：robots.txt 环境感知（dev/test Disallow，prod Allow + 后台前缀 Disallow）
 *
 * 路由一览：
 *   - GET /robots.txt
 *
 * 文档：.docs/06-24/seo后端化迁移需求.md
 */
class SeoProtocolController {
  /**
   * robots.txt
   * 环境感知策略：
   *   - production: Allow / + 后台前缀 Disallow + Sitemap 声明（按请求 Host 指向本站 sitemap）
   *   - 其他环境：Disallow /（避免测试数据被搜索引擎索引）
   */
  @routeConfig({
    method: 'get',
    path: '/robots.txt',
    summary: 'robots.txt 协议（按请求 Host 声明本站 sitemap，后台前缀 Disallow）',
    tags: ['SEO', '协议'],
    description: '搜索引擎爬虫协议。环境感知：production 允许但 Disallow 后台前缀，其他 Disallow 全站'
  })
  async robots(ctx: Context) {
    const isProd = process.env.NODE_ENV === 'production'

    // 站点根按请求 Host 选择（www / zandian 各自声明自己的 sitemap）；
    // PUBLIC_BASE_URL 缺失时 resolveSiteBaseForHost 抛错，走下方 catch 返回空 robots——
    // 不输出占位域名（对齐「禁止兜底」口径）
    let siteBase = ''
    try {
      siteBase = resolveSiteBaseForHost(ctx.host)
    } catch {
      siteBase = ''
    }

    const disallowLines = DISALLOW_PREFIXES.map((p) => `Disallow: ${p}/`).join('\n')

    const content = isProd && siteBase
      ? `# SuperUtils - Production
# Generated: ${new Date().toISOString()}
# Document: .docs/06-24/seo后端化迁移需求.md

User-agent: *
Allow: /

${disallowLines}

Sitemap: ${siteBase}/sitemap.xml
`
      : `# SuperUtils - ${process.env.NODE_ENV || 'development'}
# Generated: ${new Date().toISOString()}

User-agent: *
Disallow: /
`

    ctx.type = 'text/plain; charset=utf-8'
    ctx.set('Cache-Control', 'public, max-age=3600')
    ctx.body = content
  }
}

export { SeoProtocolController }
