/**
 * TMDB 海报 URL 构造
 *
 * 背景：image.tmdb.org 在部分网络环境 DNS 污染/连接重置，浏览器直接加载 posterPath 失败。
 *
 * 两条图片链路（2026-12-09）：
 * 1. 【优先】VITE_APP_POSTER_BASE —— Cloudflare Worker + R2：浏览器直连 CF 自定义域（国内可达），
 *    Worker 在 CF 网内读 R2、未命中 lazy 回源 b-cdn 写回。PoC 实测比后端代理快约 2 倍。
 *    路径拼成 <POSTER_BASE>/t/p/<size><posterPath>，与 Worker/R2 key 一致。
 * 2. 【回退】后端 /api/share/tmdb-image/:path —— POSTER_BASE 为空时保持旧链路（灰度秒回退）。
 *
 * 完整 URL（Bangumi lain 反代等）与 /api/ 开头的封面代理路径原样/拼 baseURL 处理，不走上面两条。
 */
const ENV = (import.meta as any).env || {}
const API_BASE =
  ENV.VITE_APP_BASE_API ||
  ENV.VITE_APP_REQUEST_BASE_URL ||
  (ENV.MODE === 'development' ? ENV.VITE_APP_PROXY_TARGET : '') ||
  ''
/** CF Worker + R2 图片域名；为空则回退后端代理（灰度开关） */
const POSTER_BASE = String(ENV.VITE_APP_POSTER_BASE || '').replace(/\/$/, '')

export function tmdbImageUrl(posterPath: string | null | undefined, size = 'w500'): string | null {
  if (!posterPath) return null
  // 完整 URL（如 Bangumi lain 反代海报，国内可直连）原样返回
  if (/^https?:\/\//.test(posterPath)) return posterPath
  // 后端图片代理根相对路径（如豆瓣封面 /api/share/douban-image/...，2026-10-09）拼 baseURL 透传
  if (posterPath.startsWith('/api/')) return `${API_BASE}${posterPath}`
  // TMDB 原生相对路径：优先 CF Worker+R2，未配置则回退后端代理
  if (POSTER_BASE) return `${POSTER_BASE}/t/p/${size}${posterPath}`
  return `${API_BASE}/api/share/tmdb-image/t/p/${size}${posterPath}`
}
