#!/usr/bin/env node
/**
 * 本地手动跑 SSG（不需要 build）
 * 用法：pnpm tsx scripts/ssg-cli.ts
 * 也可：SSG_BACKEND_URL=http://x.x.x.x pnpm tsx scripts/ssg-cli.ts
 *
 * 注意：
 *   1. 跑之前需要本地 dev 服务（或 preview 服务）已经起来，
 *      默认指向 http://localhost:3300
 *   2. 后端必须能访问到 /api/resume/public-list
 *   3. PUPPETEER_EXECUTABLE_PATH 环境变量需指向本地 Chrome 路径
 */
import { runSSG } from './ssg'

runSSG({
  backendBaseUrl: process.env.SSG_BACKEND_URL || 'http://localhost:3279',
  previewBaseUrl: process.env.SSG_PREVIEW_URL || 'http://localhost:3300',
  distDir: process.env.SSG_DIST_DIR || './dist',
  chromePath: process.env.PUPPETEER_EXECUTABLE_PATH
}).catch((err) => {
  console.error('[ssg] Fatal error:', err)
  process.exit(1)
})
