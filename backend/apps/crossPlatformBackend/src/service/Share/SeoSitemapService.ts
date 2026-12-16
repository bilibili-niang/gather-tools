/**
 * SEO Sitemap Service（R10；2026-10-26 全栈优化整改 B3 从 SeoSitemapController 下沉）
 *
 * GET /api/sitemap.xml 的数据源：动态拼接静态页 + 作品资源详情页（ONLINE 且非失效——死链不进 sitemap）。
 * 2026-11-20 优化：改为读 cron_config 物化快照（dataClean 定时任务预计算），
 * 去掉 1h 内存缓存——避免缓存过期后首次请求阻塞 2.6-3.9s。
 * 2026-11-20 双域名：站点域名收口为多站点列表（PUBLIC_BASE_URL + PUBLIC_BASE_URL_SECONDARY），
 * 按请求 Host 输出对应站点的 <loc>，快照按站点分别存两份。
 * 生产可在 CF/nginx 层把 /sitemap.xml 重写到 /api/sitemap.xml
 * （Search Console 支持任意路径 sitemap，重写非硬依赖）。
 * 来源：.docs/09-10/攒点工具需求开发文档.md §9.5；分层整改见 .docs/10-26/全栈优化整改需求文档.md §5-B3
 */
import { gzipSync, gunzipSync } from 'node:zlib'
import ShareRepository from '@/repository/ShareRepository'
import { info as logInfo, warn as logWarn } from '@/config/log4j'

const shareRepo = new ShareRepository()

/**
 * sitemap 与 SEO 推送共用的资源详情 URL 上限。
 * 2026-12-02 修复：sitemap 侧漏传该值，只取默认 5000/42090；两侧必须同源。
 */
export const SEO_SHARE_DETAIL_LIMIT = 50000

/**
 * 站点域名清单（单一 env 源）。
 *
 * - `PUBLIC_BASE_URL`（必填）：主站 www，缺失即整体失败——禁止占位域名进 sitemap
 * - `PUBLIC_BASE_URL_SECONDARY`（可选）：第二站点 zandian，未配置则只有主站一份
 *
 * 与 SeoCronService.resolveSiteBases 同一口径（改此处两处同时生效）。
 */
export function resolveSiteBases(): string[] {
  const primary = process.env.PUBLIC_BASE_URL
  if (!primary) {
    throw new Error('PUBLIC_BASE_URL 未配置，sitemap 无法生成（已中止，不输出占位域名）')
  }
  const secondary = process.env.PUBLIC_BASE_URL_SECONDARY
  return secondary ? [primary, secondary] : [primary]
}

/** 请求 Host → 站点根（剥端口与大小写差异；未匹配走主站，与前端 vite-plugin-seo-host 同口径） */
export function resolveSiteBaseForHost(hostHeader: string | undefined): string {
  const bases = resolveSiteBases()
  const host = (hostHeader || '').split(':')[0].trim().toLowerCase()
  const matched = bases.find((b) => {
    try {
      return new URL(b).host.toLowerCase() === host
    } catch {
      return false
    }
  })
  return matched ?? bases[0]
}

/**
 * 静态入口页（与前端 routeMeta 目录对齐；2026-09-29 分类页随分类体系退役移除）。
 * 2026-11-13 口径统一：补入 /landing、/home/welcome（两页均无 noindex，为真实可收录页），
 * 并 export 供 SeoCronService.collectUrls 同源引用——改此常量 sitemap 与推送同时生效。
 */
export const STATIC_PATHS = [
  '/',
  '/landing',
  '/home/welcome',
  '/share/home',
  '/share/rank',
  '/weather',
  '/tools'
]

/**
 * 多语 alternates 口径（P5 SEO D4，与前端 :localePrefix(en|ja)? 同口径）：
 * zh-CN 无前缀（保护既有中文收录），en-US → /en/*，ja-JP → /ja/*
 */
const SITE_LOCALES = [
  { hreflang: 'zh-CN', prefix: '' },
  { hreflang: 'en-US', prefix: '/en' },
  { hreflang: 'ja-JP', prefix: '/ja' }
] as const

/** sitemap 协议单文件上限：5 万 URL；每个逻辑页出 3 语，故单卷最多 16666 个逻辑页 */
export const SITEMAP_MAX_URLS_PER_PART = 50000
const PATHS_PER_PART = Math.floor(SITEMAP_MAX_URLS_PER_PART / SITE_LOCALES.length)

/** 资源增删改后失效 sitemap 快照（原从 controller 深路径导出，B3 起归位 service 层） */
export function invalidateSitemapCache() {
  // 快照存 cron_config，写路径失效通过 dataClean 定时刷新覆盖
  // 此函数保留导出兼容旧调用方，实际无效
}

/** 单站点 sitemap index 快照 key（按站点域名分份，避免两站互相覆盖） */
function snapshotKeyFor(siteBase: string): string {
  const host = new URL(siteBase).host
  return `sitemap_snapshot:${host}`
}

/** 单站点分卷快照 key */
function partSnapshotKeyFor(siteBase: string, part: number): string {
  return `sitemap_part:${new URL(siteBase).host}:${part}`
}

/** 一次拉取共享数据（两站内容一致，只查一遍库） */
export interface SitemapRows {
  shares: Array<{ id: string; updatedAt: Date | null }>
  /** workId 为作品不可变身份（2026-12-10），URL = /share/work/{workId} */
  works: Array<{ workId: string; updatedAt: Date | null }>
}

export async function fetchSitemapRows(): Promise<SitemapRows> {
  const [shares, works] = await Promise.all([
    shareRepo.listSitemapShares(SEO_SHARE_DETAIL_LIMIT),
    shareRepo.listSitemapWorks()
  ])
  return { shares, works }
}

/** XML 五字符转义——loc 含作品 slug（源自标题，可能带裸 & 空格等），未转义会导致整份 sitemap 解析失败（2026-11-25 修复） */
function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

interface SitemapPath {
  path: string
  updatedAt: string | null
  priority: string
  changefreq: string
}

/** 逻辑页清单：静态入口 + 资源详情 + 作品页（priority/changefreq 按内容形态） */
function buildSitemapPaths(rows: SitemapRows): SitemapPath[] {
  return [
    ...STATIC_PATHS.map(p => ({ path: p, updatedAt: null as string | null, priority: '1.0', changefreq: 'daily' })),
    ...rows.shares.map(r => ({
      path: `/share/detail/${r.id}`,
      updatedAt: r.updatedAt ? new Date(r.updatedAt).toISOString() : null,
      priority: '0.8',
      changefreq: 'weekly'
    })),
    ...rows.works.map(w => ({
      path: `/share/work/${w.workId}`,
      updatedAt: w.updatedAt ? new Date(w.updatedAt).toISOString() : null,
      priority: '0.7',
      changefreq: 'weekly'
    }))
  ]
}

/** 逻辑页总数 → 分卷数（每卷 ≤ 5 万 URL，3 语折算后每卷 16666 个逻辑页） */
export function sitemapPartCount(rows: SitemapRows): number {
  const total = STATIC_PATHS.length + rows.shares.length + rows.works.length
  return Math.max(1, Math.ceil(total / PATHS_PER_PART))
}

/** 单卷逻辑页区间（part 从 1 开始） */
function partRange(rows: SitemapRows, part: number): { start: number; end: number } {
  return { start: (part - 1) * PATHS_PER_PART, end: part * PATHS_PER_PART }
}

/** sitemap index：Google/Bing 均支持，单卷控制在协议上限内 */
export function buildSitemapIndexXml(siteBase: string, partCount: number): string {
  const entries = Array.from({ length: partCount }, (_, i) =>
    `  <sitemap><loc>${siteBase}/api/sitemap.xml/${i + 1}</loc></sitemap>`
  ).join('\n')
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}\n</sitemapindex>`
  )
}

/** 由共享数据拼出单站点 XML（loc 用该站点根；每个逻辑页出三语 URL + xhtml:link alternates）；part 省略即全量 */
export function buildSitemapXmlFor(
  siteBase: string,
  rows: SitemapRows,
  part?: number
): string {
  const allPaths = buildSitemapPaths(rows)
  const range = part ? partRange(rows, part) : null
  const paths = range ? allPaths.slice(range.start, range.end) : allPaths
  const localized = (localePrefix: string, path: string): string =>
    // 根路径的多语形态直接指向 /landing，避免 sitemap 收录重定向链（/en → /en/landing）；
    // zh 无前缀根路径保持 '/'，不动既有中文收录
    path === '/'
      ? localePrefix ? `${siteBase}${localePrefix}/landing` : `${siteBase}/`
      : `${siteBase}${localePrefix}${path}`
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n` +
    paths
      .flatMap(u =>
        SITE_LOCALES.map(locale =>
          `  <url>\n    <loc>${escapeXml(localized(locale.prefix, u.path))}</loc>\n` +
          SITE_LOCALES.map(alt =>
            `    <xhtml:link rel="alternate" hreflang="${alt.hreflang}" href="${escapeXml(localized(alt.prefix, u.path))}"/>\n`
          ).join('') +
          (u.updatedAt ? `    <lastmod>${u.updatedAt}</lastmod>\n` : '') +
          `    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`
        )
      )
      .join('\n') +
    `\n</urlset>`
  )
}

/** gzip 压缩后的快照载荷（cron_config.configValue 是 MEDIUMTEXT 16MB，全量多语 XML 约 182MB 必须压缩） */
export interface GzipSitemapSnapshot {
  __gzip: true
  data: string
}

/** 压缩快照：纯函数，便于回归测试 */
export function encodeSitemapSnapshot(xml: string): GzipSitemapSnapshot {
  return { __gzip: true, data: gzipSync(Buffer.from(xml, 'utf8')).toString('base64') }
}

/**
 * 解压快照：兼容改造前直接存 XML 字符串的历史行；
 * 压缩数据损坏时返回 null，让 getSitemapXml 走同步重建路径而不是吐半截 XML。
 */
export function decodeSitemapSnapshot(
  stored: string | GzipSitemapSnapshot | null | undefined
): string | null {
  if (!stored) return null
  if (typeof stored === 'string') return stored
  if (stored.__gzip === true && typeof stored.data === 'string') {
    try {
      return gunzipSync(Buffer.from(stored.data, 'base64')).toString('utf8')
    } catch {
      return null
    }
  }
  return null
}

/** 读取单站点 sitemap index 快照 */
async function readSitemapSnapshot(siteBase: string): Promise<string | null> {
  try {
    const { default: CronConfigRepository } = await import('@/repository/CronConfigRepository')
    const repo = new CronConfigRepository()
    const stored = await repo.getJson<string | GzipSitemapSnapshot | null>(snapshotKeyFor(siteBase), null)
    return decodeSitemapSnapshot(stored)
  } catch {
    return null
  }
}

/** 读取单站点分卷快照 */
async function readSitemapPart(siteBase: string, part: number): Promise<string | null> {
  try {
    const { default: CronConfigRepository } = await import('@/repository/CronConfigRepository')
    const repo = new CronConfigRepository()
    const stored = await repo.getJson<string | GzipSitemapSnapshot | null>(partSnapshotKeyFor(siteBase, part), null)
    return decodeSitemapSnapshot(stored)
  } catch {
    return null
  }
}

/** 写入一个站点的 index + 全部分卷（分卷 gzip 落库，避免 MEDIUMTEXT 16MB 上限静默失败） */
async function writeSiteSnapshots(siteBase: string, rows: SitemapRows, partCount: number): Promise<void> {
  const { default: CronConfigRepository } = await import('@/repository/CronConfigRepository')
  const repo = new CronConfigRepository()
  const host = new URL(siteBase).host
  await repo.setJson(
    snapshotKeyFor(siteBase),
    buildSitemapIndexXml(siteBase, partCount),
    `sitemap index（${host}，${partCount} 卷，dataClean 定时刷新）`
  )
  for (let part = 1; part <= partCount; part++) {
    const xml = buildSitemapXmlFor(siteBase, rows, part)
    await repo.setJson(
      partSnapshotKeyFor(siteBase, part),
      encodeSitemapSnapshot(xml),
      `sitemap 分卷 ${part}/${partCount}（${host}，gzip 压缩）`
    )
  }
}

/**
 * 刷新全部站点的 sitemap index + 分卷（供 dataClean 定时任务调用）。
 * 两站共享同一批库数据，只查一遍库再分别拼 XML。
 */
export async function refreshSitemapSnapshot(): Promise<void> {
  const bases = resolveSiteBases()
  const rows = await fetchSitemapRows()
  const partCount = sitemapPartCount(rows)
  for (const base of bases) {
    try {
      await writeSiteSnapshots(base, rows, partCount)
      logInfo(`[SeoSitemap] sitemap 快照已刷新 ${new URL(base).host}，${partCount} 卷（${(STATIC_PATHS.length + rows.shares.length + rows.works.length)} 个逻辑页）`)
    } catch (e) {
      logWarn(`[SeoSitemap] sitemap 快照写入失败 ${base}: ${(e as Error).message}`)
    }
  }
}

/**
 * 获取指定站点的 sitemap index（读 cron_config 快照；快照缺失时同步生成并写入）。
 *
 * @param hostHeader 请求 Host 头（含端口亦可），用于选择站点；未匹配走主站
 */
export async function getSitemapXml(hostHeader?: string): Promise<string> {
  const siteBase = resolveSiteBaseForHost(hostHeader)
  const snapshot = await readSitemapSnapshot(siteBase)
  if (snapshot) return snapshot
  // 快照不存在（首次部署/快照损坏）：同步生成一次并写入
  const rows = await fetchSitemapRows()
  const partCount = sitemapPartCount(rows)
  const index = buildSitemapIndexXml(siteBase, partCount)
  try {
    await writeSiteSnapshots(siteBase, rows, partCount)
  } catch { /* 写入失败不影响本次返回 */ }
  return index
}

/** 获取指定站点的分卷 XML（part 从 1 开始）；越界返回 null */
export async function getSitemapPartXml(hostHeader: string | undefined, part: number): Promise<string | null> {
  if (!Number.isInteger(part) || part < 1) return null
  const siteBase = resolveSiteBaseForHost(hostHeader)
  const cached = await readSitemapPart(siteBase, part)
  if (cached) return cached
  // 分卷快照缺失：同步重建（与 index 缺失路径同源）
  const rows = await fetchSitemapRows()
  if (part > sitemapPartCount(rows)) return null
  const xml = buildSitemapXmlFor(siteBase, rows, part)
  try {
    const { default: CronConfigRepository } = await import('@/repository/CronConfigRepository')
    await new CronConfigRepository().setJson(
      partSnapshotKeyFor(siteBase, part),
      encodeSitemapSnapshot(xml),
      `sitemap 分卷 ${part}（${new URL(siteBase).host}，gzip 压缩）`
    )
  } catch { /* 写入失败不影响本次返回 */ }
  return xml
}
