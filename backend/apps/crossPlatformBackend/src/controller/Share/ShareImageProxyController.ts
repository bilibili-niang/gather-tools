/**
 * Share Image Proxy Controller - 图片反代 2 端点（tmdbImage/doubanImage）
 *
 * 自 ShareController 拆出（纯移动：方法体/装饰器/注释逐字保留）
 * Tags: ['资源分享']，node:https / fetch 转发工具原样
 *
 * 2026-11-20 优化：TMDB 海报代理新增 LRU 内存缓存（上限 500 张），
 * 热门图片命中缓存直接返回，避免每次请求都转发到 CDN（1-2.7s）。
 */

import https from 'node:https'
import { DESKTOP_UA } from '@/utils/httpFetch'
import { routeConfig } from 'koa-swagger-decorator'
import { Context } from 'koa'
import { ctxBody, ResponseCode } from '@/utils'
import { tmdbMetaService } from '@/service/Share/TmdbMetaService'

/** TMDB 海报 LRU 缓存（Map 保持插入顺序，超限删除最旧） */
const tmdbImageCache = new Map<string, { body: Buffer; type: string | null }>()
const TMDB_CACHE_MAX = 500

function tmdbCacheGet(key: string) {
  const hit = tmdbImageCache.get(key)
  if (hit) {
    // 命中后移到末尾（最近使用）
    tmdbImageCache.delete(key)
    tmdbImageCache.set(key, hit)
  }
  return hit
}

function tmdbCacheSet(key: string, value: { body: Buffer; type: string | null }) {
  if (tmdbImageCache.size >= TMDB_CACHE_MAX) {
    // 删除最旧（Map 迭代顺序 = 插入顺序，第一个即最旧）
    const oldest = tmdbImageCache.keys().next().value
    if (oldest !== undefined) tmdbImageCache.delete(oldest)
  }
  tmdbImageCache.set(key, value)
}

class ShareImageProxyController {
  // ========== TMDB 海报代理（image.tmdb.org 本机 DNS 污染/连接重置，经后端固定 IP 直连转发） ==========

  /** 海报图片代理：/api/share/tmdb-image/t/p/w500/xxx.jpg → image.tmdb.org 同路径 */
  @routeConfig({
    method: 'get',
    path: '/share/tmdb-image/:tmdbPath(.*)',
    summary: 'TMDB 图片代理（image.tmdb.org 被污染时由后端 CloudFront 固定 IP 直连转发；path 为 t/p/<size>/<file> 完整图片路径）',
    tags: ['资源分享']
  })
  async tmdbImage(ctx: Context) {
    try {
      const imgPath = String((ctx.params as any).tmdbPath || '')
      // 安全校验：只允许 t/p/<size>/<hash>.<ext> 形态，防 SSRF
      if (!/^t\/p\/[\w-]+\/[\w-]+\.(jpg|png|webp|svg)$/i.test(imgPath)) {
        ctx.status = ResponseCode.BAD_REQUEST
        ctx.body = ctxBody({ success: false, code: ResponseCode.BAD_REQUEST, msg: '非法图片路径' })
        return
      }
      // LRU 缓存命中：直接返回，避免转发 CDN
      const cached = tmdbCacheGet(imgPath)
      if (cached) {
        ctx.set('content-type', cached.type || 'image/jpeg')
        ctx.set('cache-control', 'public, max-age=604800')
        ctx.set('x-cache', 'HIT')
        ctx.body = cached.body
        return
      }
      const config = await tmdbMetaService.getConfig()
      // 上游链：b-cdn 直连（image.tmdb.org 的 CNAME 真源，本机实测 10/10 稳定）→
      // 配置的固定 IP → image.tmdb.org 域名（生产出口 DNS 正常时可用）
      const upstreams: string[] = ['tmdb-image-prod.b-cdn.net']
      if (config.fixedIp) upstreams.push(config.fixedIp)
      upstreams.push('image.tmdb.org')
      const fetchOnce = (h: string) =>
        new Promise<{ status: number; body: Buffer; type: string | null }>((resolve, reject) => {
          const req = https.get(
            { host: h, path: `/${imgPath}`, servername: h, headers: { host: 'image.tmdb.org', accept: 'image/*' }, timeout: 12000 },
            res => {
              const chunks: Buffer[] = []
              res.on('data', c => chunks.push(c as Buffer))
              res.on('end', () => resolve({ status: res.statusCode || 502, body: Buffer.concat(chunks), type: (res.headers['content-type'] as string | null) || null }))
            }
          )
          req.on('timeout', () => req.destroy(new Error('上游超时')))
          req.on('error', reject)
        })
      let result: { status: number; body: Buffer; type: string | null } | null = null
      let lastErr: unknown = null
      for (const up of upstreams) {
        try {
          result = await fetchOnce(up)
          if (result.status === 200) break
        } catch (e) {
          lastErr = e
        }
      }
      if (!result || result.status !== 200) {
        ctx.status = (result?.status as number) || 502
        ctx.body = ctxBody({ success: false, code: ctx.status, msg: `TMDB 图片上游不可达${lastErr ? `: ${(lastErr as Error).message?.slice(0, 60)}` : ''}` })
        return
      }
      // 写入 LRU 缓存
      tmdbCacheSet(imgPath, { body: result.body, type: result.type })
      ctx.set('content-type', result.type || 'image/jpeg')
      ctx.set('cache-control', 'public, max-age=604800')
      ctx.set('x-cache', 'MISS')
      ctx.body = result.body
    } catch (e) {
      ctx.status = ResponseCode.INTERNAL_ERROR
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: `海报代理失败: ${e?.message || e}` })
    }
  }

  // ========== 豆瓣封面代理（doubanio 图床强制 *.douban.com Referer，浏览器直挂 418/403，2026-10-09） ==========

  /** 豆瓣封面代理（书籍 view/subject/*、影视 view/photo/*）：/api/share/douban-image/<图片路径> → doubanio 同路径（带豆瓣 Referer） */
  @routeConfig({
    method: 'get',
    path: '/share/douban-image/:doubanPath(.*)',
    summary: '豆瓣封面代理（doubanio 图床强制豆瓣 Referer，由后端带 Referer 转发；path 为 view/subject/<size>/public/<file> 完整图片路径）',
    tags: ['资源分享']
  })
  async doubanImage(ctx: Context) {
    try {
      const imgPath = String((ctx.params as any).doubanPath || '')
      // 安全校验：只允许 view/subject/<size>/public/<file> 或 view/photo/<ratio>/public/<file> 形态，防 SSRF
      // （2026-12-10 影视接入：suggest 的 img 与详情 cover_url 走 view/photo/m_ratio_poster/public/*）
      if (!/^view\/(subject\/[a-z]+|photo\/[a-z_]+)\/public\/[\w-]+\.(jpg|png|webp)$/i.test(imgPath)) {
        ctx.status = ResponseCode.BAD_REQUEST
        ctx.body = ctxBody({ success: false, code: ResponseCode.BAD_REQUEST, msg: '非法图片路径' })
        return
      }
      // 尺寸候选链：l（大图，provider 出口统一提质）404 时回退 s（suggest 原始尺寸——部分老条目无 l 变体）
      const paths = /\/subject\/l\//i.test(imgPath)
        ? [imgPath, imgPath.replace(/\/subject\/l\//i, '/subject/s/')]
        : [imgPath]
      let lastStatus = 502
      for (const p of paths) {
        for (const host of DOUBAN_IMAGE_HOSTS) {
          let res: Response
          try {
            res = await fetch(`https://${host}/${p}`, {
              // photo 路径是影视图（movie.douban.com 为准），subject 路径是书籍图
              headers: { Referer: /^view\/photo\//i.test(imgPath) ? 'https://movie.douban.com/' : 'https://book.douban.com/', 'User-Agent': DOUBAN_IMAGE_UA, accept: 'image/*' },
              signal: AbortSignal.timeout(12000)
            })
          } catch {
            continue // 该 host 网络失败，试下一个
          }
          if (res.status === 200) {
            ctx.set('content-type', res.headers.get('content-type') || 'image/jpeg')
            ctx.set('cache-control', 'public, max-age=604800')
            ctx.body = Buffer.from(await res.arrayBuffer())
            return
          }
          lastStatus = res.status
          if (res.status !== 404) break // 404 换尺寸重试；418/403 反爬换 host 也没用，直接出
        }
      }
      ctx.status = lastStatus
      ctx.body = ctxBody({ success: false, code: lastStatus, msg: '豆瓣封面拉取失败' })
    } catch (e) {
      ctx.status = ResponseCode.INTERNAL_ERROR
      ctx.body = ctxBody({ success: false, code: ResponseCode.INTERNAL_ERROR, msg: `豆瓣封面代理失败: ${e?.message || e}` })
    }
  }

}

/** 豆瓣图片上游 host 链（doubanio 多 CDN 分片同构，任一可服务任意条目图） */
const DOUBAN_IMAGE_HOSTS = ['img3.doubanio.com', 'img1.doubanio.com']
const DOUBAN_IMAGE_UA = DESKTOP_UA

export { ShareImageProxyController }
