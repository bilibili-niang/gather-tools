/**
 * Vercel Serverless Function - admin API proxy
 *
 * The Vercel project uses frontApps/ as its Root Directory, so API functions
 * must live under frontApps/api/. The catch-all function keeps the browser
 * contract (/api/*) identical to the Koa API contract.
 */

const http = require('http')
const https = require('https')
const { URL } = require('url')

const BACKEND_TARGET = process.env.BACKEND_TARGET || 'https://play.fight4beauty.com'

module.exports = (req, res) => {
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS, PATCH')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Blade-Auth, X-Secret, X-Cron-Type')
    res.setHeader('Access-Control-Max-Age', '86400')
    res.writeHead(204)
    return res.end()
  }

  const backendUrl = new URL(req.url, BACKEND_TARGET)
  const chunks = []

  req.on('data', (chunk) => chunks.push(chunk))
  req.on('end', () => {
    const body = Buffer.concat(chunks)
    const headers = { ...req.headers }
    delete headers.host

    const client = backendUrl.protocol === 'https:' ? https : http
    const proxyReq = client.request(
      backendUrl.href,
      {
        method: req.method,
        headers,
        timeout: 30000,
      },
      (proxyRes) => {
        res.setHeader('Access-Control-Allow-Origin', '*')
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS, PATCH')
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Blade-Auth, X-Secret, X-Cron-Type')

        for (const [key, value] of Object.entries(proxyRes.headers)) {
          if (!['access-control-allow-origin', 'access-control-allow-methods', 'access-control-allow-headers'].includes(key.toLowerCase())) {
            res.setHeader(key, value)
          }
        }

        res.writeHead(proxyRes.statusCode || 200)
        proxyRes.pipe(res)
      }
    )

    proxyReq.on('error', (err) => {
      console.error('[Proxy Error]', err.message)
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({
          code: 500,
          success: false,
          msg: '代理请求失败',
          data: null,
        }))
      }
    })

    proxyReq.on('timeout', () => {
      proxyReq.destroy()
      if (!res.headersSent) {
        res.writeHead(504, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({
          code: 504,
          success: false,
          msg: '代理请求超时',
          data: null,
        }))
      }
    })

    if (body.length > 0) {
      proxyReq.write(body)
    }
    proxyReq.end()
  })
}
