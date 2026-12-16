/**
 * SEO Sitemap Controller（R10）
 *
 * GET /api/sitemap.xml：薄路由层（2026-10-26 分层整改 B3——构建逻辑下沉
 * [SeoSitemapService](../../../service/Share/SeoSitemapService.ts)，本文件只留路由与响应）。
 * 来源：.docs/09-10/攒点工具需求开发文档.md §9.5；整改：.docs/10-26/全栈优化整改需求文档.md §5-B3
 */
import { Context } from 'koa'
import { routeConfig } from 'koa-swagger-decorator'
import { getSitemapPartXml, getSitemapXml } from '@/service/Share/SeoSitemapService'

class SeoSitemapController {
  @routeConfig({
    method: 'get',
    path: '/sitemap.xml',
    summary: 'sitemap.xml（公开）：静态页 + 在线且非失效资源详情页，按请求 Host 输出对应站点，cron_config 快照',
    tags: ['资源分享']
  })
  async sitemap(ctx: Context) {
    try {
      ctx.type = 'application/xml; charset=utf-8'
      // ctx.host 含端口，service 内部按站点域名匹配（未匹配走主站）
      ctx.body = await getSitemapXml(ctx.host)
    } catch {
      ctx.type = 'application/xml; charset=utf-8'
      ctx.body = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>'
    }
  }

  @routeConfig({
    method: 'get',
    path: '/sitemap.xml/:part',
    summary: 'sitemap.xml 分卷（公开）：由 sitemap index 引用，单卷 ≤ 5 万 URL',
    tags: ['资源分享']
  })
  async sitemapPart(ctx: Context) {
    ctx.type = 'application/xml; charset=utf-8'
    const part = Number((ctx.params as any)?.part)
    const xml = await getSitemapPartXml(ctx.host, part).catch(() => null)
    ctx.body = xml ?? '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"></urlset>'
  }
}

export default SeoSitemapController
