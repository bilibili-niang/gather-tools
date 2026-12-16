/**
 * Koa 应用入口配置
 * 负责应用初始化、中间件挂载、静态资源服务和路由配置
 */

import koa from 'koa'
import indexRouter from '@/router/index'
import apiIndexRouter from '@/router/api-index'
import koaBody from 'koa-body'
import koaHelmet from 'koa-helmet'
import path from 'path'
import onError from 'koa-onerror'
import staticFiles from 'koa-static'
import mount from 'koa-mount'
import fs from 'fs'
import { ensureDirSync } from '@behind/common'

// 上传目录锚定包根 src/upload (2026-11-18 修复): dev 运行于 src/app、prod 编译后运行于
// dist/src/app, 原 `../upload` 在 prod 指向 dist/src/upload——tsc 不复制图片, 该目录恒空,
// 历史上传全部 404("这里是无人之境")且新上传写进 dist 会随重建丢失。向上查找 package.json
// 定位包根 (dist 下无 package.json 已实测), 两种运行模式解析到同一真实目录;
// src/upload 已 gitignore, 部署 git pull 不会清空。
const findPkgRoot = (start: string): string => {
  let dir = start
  while (!fs.existsSync(path.join(dir, 'package.json'))) {
    const parent = path.dirname(dir)
    if (parent === dir) throw new Error(`uploadDir: 未找到包含 package.json 的上级目录 (${start})`)
    dir = parent
  }
  return dir
}
const uploadDir = path.join(findPkgRoot(__dirname), 'src', 'upload')
ensureDirSync(uploadDir)
import { error, trace, logIllegalRequest, ILLEGAL_ROUTE_WHITELIST } from '@/config/log4j'
import { formatError } from '@behind/utils'
import { ctxBody, ResponseCode } from '@/utils'
import { loggerMiddleware } from '@/middleware/loggerMiddleware'
import { jwtMiddleware } from '@/middleware'
import { metricsMiddleware } from '@/middleware/metrics'

/**
 * yesong H5 构建产物目录
 * 挂载到 /mini-app 路径，提供小程序 H5 版本的静态资源服务
 */
const yesongH5Root = path.resolve(__dirname, '../../../../web-mini/apps/yesong/dist/h5/mini-app')

/**
 * 视频静态目录
 * 挂载到 /video 路径，用于存储和提供视频文件
 */
const videoRoot = path.join(__dirname, '../static/video')
ensureDirSync(videoRoot)

/**
 * admin 前端构建产物目录
 * 挂载到 /admin 路径，提供管理后台静态资源服务
 */
const adminRoot = path.join(__dirname, '../../static/admin')
ensureDirSync(adminRoot)

const app = new koa()

/**
 * 错误处理配置
 * 捕获应用中的未处理错误，统一返回 JSON 格式的错误响应
 */
onError(app, {
  // json 分支：ctx.body 必须传**对象**，不能预 stringify——koa-onerror 在本分支末尾
  // 会执行 `this.body = JSON.stringify(this.body)` 再 res.end（其默认 json 实现给的也是对象）。
  // 若这里先 stringify 成字符串，会被二次序列化成 `"{\"code\":400,...}"`：axios 只 parse
  // 一次拿到 string，err.response.data.msg 取不到，前端 useRequestErrorMessage 只能落到
  // err.message（"Request failed with status code 400"），业务 msg（如「手机号格式不正确…」）
  // 永不展示（2026-12-15 实测：Accept: application/json 走本分支必现）。
  json: function (err, ctx) {
    const isValidationError = Array.isArray((err as any)?.issues) || Array.isArray((err as any)?.errors)
    ctx.status = isValidationError ? ResponseCode.BAD_REQUEST : (err.status || ResponseCode.BAD_REQUEST)
    const formatted = formatError(err)
    ctx.body = ctxBody({
      code: ctx.status,
      success: false,
      msg: formatted.message,
      data: { issues: formatted.issues, detail: formatted.detail }
    })
  },
  // html 分支不经过上面的二次 stringify（koa-onerror 直接 res.end(this.body)），
  // body 必须保持字符串，传对象会在 res.end 抛类型错误
  html: function (err, ctx) {
    const isValidationError = Array.isArray((err as any)?.issues) || Array.isArray((err as any)?.errors)
    ctx.status = isValidationError ? ResponseCode.BAD_REQUEST : (err.status || ResponseCode.BAD_REQUEST)
    const formatted = formatError(err)
    ctx.body = JSON.stringify(ctxBody({
      code: ctx.status,
      success: false,
      msg: formatted.message,
      data: { issues: formatted.issues, detail: formatted.detail }
    }))
  }
})

/**
 * 中间件链配置
 * 按顺序挂载各类中间件
 */
// @ts-ignore
app
  // 0. 安全响应头（helmet）：补齐商业基线安全头（X-Content-Type-Options / X-Frame-Options / HSTS / Referrer-Policy 等）
  .use(koaHelmet({
    contentSecurityPolicy: false, // 静态挂载的 admin/mini-app 为历史构建产物，先关 CSP 防破站，后续单独立项
    crossOriginEmbedderPolicy: false,
    // CORP 放宽 cross-origin (2026-11-18 简历 PDF 导出修复): /upload 公开图片要被前端域
    // (zandian/www) 的 <img> 跨源渲染, helmet 默认 same-origin 会挡 no-cors 跨源图片
    // (zandian 页实测 img onerror、fetch 正常)。ACAO 本就全开 *, 图片公开可嵌, 无新增暴露面。
    crossOriginResourcePolicy: { policy: 'cross-origin' }
  }))
  // 1. 请求体解析：支持 multipart/form-data 文件上传
  .use(koaBody({
    multipart: true,
    formidable: {
      uploadDir, // 设置上传目录
      keepExtensions: true // 保留文件拓展名
    }
  }))
  // 2. 日志记录中间件：记录请求日志
  .use(loggerMiddleware)
  // 3. CORS 跨域配置：允许本地开发和自定义请求头
  .use(async (ctx, _next) => {
    ctx.set('Access-Control-Allow-Origin', '*')
    // 允许前端发送的头，包含 Authorization 与 Blade-Auth 等
    const reqHeaders = ctx.get('Access-Control-Request-Headers')
    const allowHeaders = reqHeaders || 'Content-Type, Authorization, Blade-Auth'
    ctx.set('Access-Control-Allow-Headers', allowHeaders)
    ctx.set('Access-Control-Expose-Headers', 'Content-Type, Authorization, Blade-Auth, X-Renewed-Token')
    ctx.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS')
    // 预检请求直接返回 204，避免浏览器阻塞
    if (ctx.method === 'OPTIONS') {
      ctx.status = 204
      return
    }
    await _next()
  })
  // 4. JWT 认证中间件：解析 Token 并挂载到 ctx
  .use(jwtMiddleware)
  // 4.5 Prometheus 指标中间件：只统计 API 流量（静态资源挂载在其后，不经过它、不计入——实施方案已注明可接受）
  .use(metricsMiddleware)
  // 5. 静态资源服务：HTML 模板目录
  .use(staticFiles(path.join(__dirname, '../static/views/'), { extensions: ['html'] }))
  // 6. 静态资源服务：图标目录
  .use(staticFiles(path.join(__dirname, '../static/icons/'), { extensions: ['png'] }))
  // 7. 静态资源服务：日志目录
  .use(staticFiles(path.join(__dirname, '../logs/'), { extensions: ['log'] }))
  // 8. 上传文件静态服务：挂载到 /upload 前缀
  .use(mount('/upload', staticFiles(uploadDir)))
  // 9. 视频文件静态服务：挂载到 /video 前缀
  .use(mount('/video', staticFiles(videoRoot)))
  // 10. yesong H5 静态资源：挂载到 /mini-app 前缀
  .use(mount('/mini-app', staticFiles(yesongH5Root)))
  // 11. admin 前端静态资源：挂载到 /admin 前缀
  .use(mount('/admin', staticFiles(adminRoot)))
  // 12. admin 前端构建产物的绝对路径资源（Vite 默认输出 /assets、/favicon-*.svg）
  .use(mount('/assets', staticFiles(path.join(adminRoot, 'assets'))))
  .use(mount('/favicon-dark.svg', staticFiles(adminRoot)))
  .use(mount('/favicon-light.svg', staticFiles(adminRoot)))
  // 11. 主路由
  .use(indexRouter.routes())
  // 12. API 路由（带 /api 前缀，兼容前端请求）
  .use(apiIndexRouter.routes())
  /**
   * SPA 路由回退中间件
   * 处理单页应用的前端路由，优先匹配 mini-app，其次匹配 yesong-admin
   * 
   * 逻辑说明：
   * 1. 只处理 GET/HEAD 请求且未被处理的请求（404 或无响应）
   * 2. mini-app 优先：路径包含 mini-app 且非静态资源时，回退到 index.html
   * 3. yesong-admin 兜底：路径以 /yesong-admin 开头时，回退到 admin 的 index.html
   */
  .use(async (ctx, next) => {
    // 先让前面中间件（静态与路由）有机会处理
    await next()

    const method = ctx.method
    const pathName = ctx.path
    const isGetLike = method === 'GET' || method === 'HEAD'
    const noResponse = ctx.body === undefined || ctx.status === 404

    // 1) mini-app 优先：当路径包含 mini-app 且未被处理时，对非静态资源回退到打包入口
    if (isGetLike && noResponse && pathName.includes('mini-app')) {
      const isAsset = /\.(js|css|png|jpe?g|gif|svg|ico|json|map|woff2?|ttf)$/.test(pathName)
      if (!isAsset) {
        const miniIndex = path.join(yesongH5Root, 'index.html')
        if (fs.existsSync(miniIndex)) {
          ctx.type = 'html'
          ctx.status = 200
          ctx.body = fs.createReadStream(miniIndex)
          return
        }
      }
    }

    // 2) yesong-admin 兜底：当以 /yesong-admin 开头且未被处理时，回退到 admin 的入口
    if (isGetLike && noResponse && pathName.startsWith('/yesong-admin')) {
      const adminIndex = path.join(__dirname, '../static/views/yesong-admin/index.html')
      if (fs.existsSync(adminIndex)) {
        ctx.type = 'html'
        ctx.status = 200
        ctx.body = fs.createReadStream(adminIndex)
        return
      }
    }

    // 3) admin 前端兜底：当以 /admin 开头且未被处理时，回退到前端构建入口
    if (isGetLike && noResponse && pathName.startsWith('/admin')) {
      const adminIndex = path.join(adminRoot, 'index.html')
      if (fs.existsSync(adminIndex)) {
        ctx.type = 'html'
        ctx.status = 200
        ctx.body = fs.createReadStream(adminIndex)
        return
      }
    }
  })
  /**
   * 全局错误监听
   * 捕获应用运行时的错误，记录日志并返回统一错误响应
   */
  .on('error', async (err, ctx, _next) => {
    ctx.status = ResponseCode.INTERNAL_ERROR
    error(JSON.stringify(err), {
      ip: ctx.ip,
      method: ctx.method,
      path: ctx.path,
      statusCode: ctx.status,
      headers: ctx.headers,
      payload: ctx.request.body ?? ctx.query,
      userAgent: ctx.headers['user-agent'] as string
    })
    const formatted = formatError(err)
    ctx.body = ctxBody({
      code: ResponseCode.INTERNAL_ERROR,
      success: false,
      msg: formatted.message,
      data: { issues: formatted.issues, detail: formatted.detail }
    })
  })
  /**
   * 404 处理中间件
   * 当所有中间件都无法匹配请求时，返回自定义 404 响应
   */
  .use((ctx) => {
    if (ctx.body !== undefined && ctx.status !== 404) {
      return
    }
    // 裸根路径：返回 SEO 友好 landing（白名单外不进库；canonical 指前端真站）
    if (ctx.path === '/') {
      const baseUrl = process.env.PUBLIC_BASE_URL || 'https://fight4beauty.com'
      ctx.status = 200
      ctx.type = 'text/html; charset=utf-8'
      ctx.body = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>攒点工具 API · ${baseUrl}</title>
<meta name="description" content="攒点工具（fight4beauty.com）后端 API 服务入口">
<link rel="canonical" href="${baseUrl}">
<meta name="robots" content="index,follow">
<meta property="og:type" content="website">
<meta property="og:title" content="攒点工具 API">
<meta property="og:url" content="${baseUrl}">
</head>
<body>
<h1>攒点工具 API</h1>
<p>这是 API 后端服务。前端站点：<a href="${baseUrl}">${baseUrl}</a></p>
<ul>
<li>前端：<a href="${baseUrl}">${baseUrl}</a></li>
<li>接口文档：<a href="/swagger-html">/swagger-html</a></li>
<li>站点地图：<a href="${baseUrl}/sitemap.xml">${baseUrl}/sitemap.xml</a></li>
</ul>
</body>
</html>`
      return
    }
    // 未匹配任何路由 → 非白名单路径落库 illegal_request（取代原日志副作用机制）
    if (!ILLEGAL_ROUTE_WHITELIST.some(reg => reg.test(ctx.path))) {
      logIllegalRequest({
        ip: ctx.ip,
        method: ctx.method,
        path: ctx.path,
        statusCode: 404,
        level: 'warn',
        reason: 'no route matched',
        headers: ctx.headers,
        payload: ctx.request.body ?? ctx.query,
        userAgent: ctx.headers['user-agent'] as string
      })
    }
    trace('未知url ' + ctx.request.url, {
      ip: ctx.ip,
      method: ctx.method,
      path: ctx.path,
      statusCode: 404,
      headers: ctx.headers,
      payload: ctx.request.body ?? ctx.query,
      userAgent: ctx.headers['user-agent'] as string
    })
    // Accept 协商：浏览器/HTML 客户端（text/html、xhtml）→ 302 到前端；其他（含 curl、*/*、API 客户端）→ 404 JSON 保留契约
    const accept = (ctx.headers.accept || '').toLowerCase()
    const isBrowserLike = accept.includes('text/html') || accept.includes('application/xhtml')
    ctx.status = ResponseCode.NOT_FOUND
    if (isBrowserLike) {
      const baseUrl = process.env.PUBLIC_BASE_URL || 'https://fight4beauty.com'
      ctx.redirect(baseUrl)
      return
    }
    ctx.body = ctxBody({
      success: false,
      code: ResponseCode.NOT_FOUND,
      msg: `这里是无人之境`,
    })
  })

export default app
