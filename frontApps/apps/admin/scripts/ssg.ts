#!/usr/bin/env node
/**
 * Phase 4 SSG 钩子
 * build 完成后调用：拉后端公开简历列表，为每个公开简历生成静态 HTML
 *
 * 依赖：puppeteer-core（已装在 devDependencies，Phase 1 引入）
 * 调用：在 vite.config.ts 的 closeBundle 钩子中触发
 *
 * 文档：.docs/06-23/SEO主动推送URL索引功能需求.md（Phase 4）
 */

import path from 'node:path'
import fs from 'node:fs/promises'
import { createRequire } from 'node:module'

// puppeteer-core 是 CJS 模块，ESM 上下文需用 createRequire 加载
const _require = createRequire(import.meta.url)
// @ts-ignore - puppeteer-core 是 CJS 导出
const puppeteer = _require('puppeteer-core') as typeof import('puppeteer-core')

/** 公开简历项（后端 /api/resume/public-list 返回结构） */
export interface PublicResumeItem {
  /** 简历主键 */
  id: string
  /** 简历标题 */
  title: string
  /** SEO slug（可选，缺失则用 id） */
  slug?: string
  /** 更新时间（ISO 字符串） */
  updatedAt: string
}

/** 后端统一响应（参考 skills/backend-response-contract） */
interface BackendResponse<T> {
  code: number
  success: boolean
  msg: string
  data: T
}

/** 后端公开简历列表响应 data */
interface PublicListData {
  records: PublicResumeItem[]
  total: number
  current: number
  size: number
}

/** runSSG 入参 */
export interface SSGOptions {
  /** 后端 API 基础 URL（如 http://localhost:3279） */
  backendBaseUrl: string
  /** Vite dev/preview 服务地址（如 http://localhost:3300） */
  previewBaseUrl: string
  /** build 产物目录 */
  distDir: string
  /** Chrome 可执行路径（缺省读 PUPPETEER_EXECUTABLE_PATH） */
  chromePath?: string
  /** 单页渲染超时（ms） */
  renderTimeout?: number
  /** 并发抓取数（默认 5，避免打爆本地 dev 服务） */
  concurrency?: number
  /** 拉取条数上限（默认 1000） */
  fetchLimit?: number
}

/**
 * 拉公开简历列表
 * 接口契约：GET /api/resume/public-list?limit=N
 *   响应：{ code, success, msg, data: { records, total, current, size } }
 */
async function fetchPublicResumes(
  backendBaseUrl: string,
  limit: number
): Promise<PublicResumeItem[]> {
  const url = `${backendBaseUrl.replace(/\/+$/, '')}/api/resume/public-list?limit=${limit}`
  console.log(`[ssg] Fetching public resumes from: ${url}`)

  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' }
  })

  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ${res.statusText}`)
  }

  const json = (await res.json()) as BackendResponse<PublicListData>

  if (!json.success) {
    throw new Error(`Backend error: ${json.msg || 'unknown'} (code=${json.code})`)
  }

  if (!json.data || !Array.isArray(json.data.records)) {
    throw new Error('Backend response data.records is not an array')
  }

  console.log(
    `[ssg] Found ${json.data.records.length} public resumes (total: ${json.data.total})`
  )
  return json.data.records
}

/**
 * 用 puppeteer 抓取单页 HTML
 * 单条失败不抛出，返回 null 让调用方累计 fail 计数
 */
async function capturePage(
  browser: import('puppeteer-core').Browser,
  url: string,
  renderTimeout: number
): Promise<string | null> {
  const page = await browser.newPage()
  try {
    await page.setViewport({ width: 1440, height: 900 })
    await page.goto(url, { waitUntil: 'networkidle0', timeout: renderTimeout })

    // 等待 Vue SPA 完成渲染（监听 render-event）
    // 与 vite.config.ts 的 prerender.renderAfterDocumentEvent 保持一致
    await page.evaluate(() => {
      return new Promise<void>((resolve) => {
        const timeout = setTimeout(resolve, 5000) // 兜底 5s
        document.addEventListener(
          'render-event',
          () => {
            clearTimeout(timeout)
            resolve()
          },
          { once: true }
        )
      })
    })

    return await page.content()
  } catch (err) {
    console.warn(`[ssg] Failed to capture ${url}:`, (err as Error).message)
    return null
  } finally {
    await page.close()
  }
}

/**
 * 写入 dist 目录
 * 路径：dist/{route}/index.html
 */
async function writeHtml(distDir: string, route: string, html: string): Promise<void> {
  const filePath = path.join(distDir, route, 'index.html')
  await fs.mkdir(path.dirname(filePath), { recursive: true })
  await fs.writeFile(filePath, html, 'utf-8')
}

/**
 * 主入口
 * 整体流程：
 *   1. 拉公开简历列表（失败则 warn 跳过，不抛阻塞）
 *   2. 启动 puppeteer 浏览器
 *   3. 限流并发抓取（默认 5 并发）
 *   4. 写 dist/{slug|id}/index.html
 *   5. 汇总日志
 */
export async function runSSG(options: SSGOptions): Promise<void> {
  const {
    backendBaseUrl,
    previewBaseUrl,
    distDir,
    chromePath = process.env.PUPPETEER_EXECUTABLE_PATH,
    renderTimeout = 30000,
    concurrency = 5,
    fetchLimit = 1000
  } = options

  // 1. 拉列表（失败 warn 后直接 return，不阻塞 build）
  let resumes: PublicResumeItem[]
  try {
    resumes = await fetchPublicResumes(backendBaseUrl, fetchLimit)
  } catch (err) {
    console.warn(`[ssg] Skip SSG: ${(err as Error).message}`)
    console.warn('[ssg] 提示：后端 /api/resume/public-list 可能尚未实现，或 SSG_BACKEND_URL 配错')
    return
  }

  if (resumes.length === 0) {
    console.log('[ssg] No public resumes to render')
    return
  }

  // 2. 启动浏览器
  console.log(`[ssg] Launching puppeteer (chrome: ${chromePath || 'default'})...`)
  const browser = await puppeteer.launch({
    headless: true,
    executablePath: chromePath,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-dev-shm-usage',
      '--disable-gpu'
    ]
  })

  let success = 0
  let fail = 0
  try {
    // 3. 限流并发抓取
    for (let i = 0; i < resumes.length; i += concurrency) {
      const batch = resumes.slice(i, i + concurrency)
      await Promise.all(
        batch.map(async (resume) => {
          const route = resume.slug
            ? `resume/${resume.slug}`
            : `resume/${resume.id}`
          const url = `${previewBaseUrl.replace(/\/+$/, '')}/${route}`
          const html = await capturePage(browser, url, renderTimeout)
          if (html) {
            await writeHtml(distDir, route, html)
            success++
            console.log(`[ssg] OK  ${url} -> dist/${route}/index.html`)
          } else {
            fail++
          }
        })
      )
    }
  } finally {
    await browser.close()
  }

  console.log(`[ssg] Done. Success: ${success}, Fail: ${fail}`)
}
