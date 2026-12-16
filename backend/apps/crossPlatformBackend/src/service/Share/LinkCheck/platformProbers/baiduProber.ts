/**
 * 百度网盘探测器（verify → BDCLND → 分享页 → /share/list 递归建树）
 *
 * 2026-09-08 重构：移植 .temp/baidu-tree-demo/（2026-09-03 实测验证）的递归链路，
 * 修复旧实现"只抓分享页 HTML 内嵌 file_list 顶层一层、子目录永不展开"的问题。
 *
 * 链路（demo step1→step3 + backfill 186 条实测）：
 * - 带提取码：GET /share/init（拿 BAIDUID 基础 cookie）→ POST /share/verify?pwd=
 *   → errno 0 得 randsk（BDCLND cookie）；-9/-6 码错 INVALID；-12 需码（VALID）；
 *   -20/-62 频控/安全验证 ERROR 不误杀；105/2/4 分享失效 INVALID
 * - 列目录凭据：分享页 HTML 内嵌 yunData 的 shareid + share_uk
 * - 递归：GET /share/list?shareid=&uk=&dir=路径&page=1&num=100&root=1（根），
 *   isdir=1 的条目用其 path 作下层 dir 继续列，直到自然到底
 * - 无码分享直接 GET 分享页即可直出内容页（含 shareid/uk）
 *
 * 约束（对齐夸克/阿里语义，常量见 probeLimits.ts）：
 * - maxDepth 100（2026-09-08 用户决策：递归到底）；真正兜底是 maxEntries(2000) + budgetMs(30s)，
 *   超限如实标 truncated=true，fileCount 语义 = 树内实际条目数
 * - errno=-21 列表处罚态（实测约 15%）：链接保持 VALID 不误杀，树置 null 写明原因
 * - 防爬混淆名（"浴y血x黑h帮b"）是平台侧文件名，原样保留交由 titleMatcher 清洗
 *
 * 失效判定（沿用旧实现实测结论）：
 * - 无码失效分享 HTTP 404/410；title/正文命中失效文案 INVALID
 * - title 含"请输入提取码"= 缺码（VALID，分享存在）
 * - title 后缀 "_免费高速下载|百度网盘-分享无限制" 需剥除
 */

import { LINK_STATUS } from '@/config/shareEnums'
import type { FileTreeNode } from '@/schema/share/Share'
import { DESKTOP_UA, requestWithTimeout } from '@/utils/httpFetch'
import { stripReleaseNoise } from '@/service/Share/TmdbMetaService'
import { detailOnlyLogger } from '@/config/log4j'
import { sleep, sumFileSize, composeTreeRoot } from './shared'
import type { ProberProbeOptions, ProberProbeResult } from './types'

/**
 * 百度跨调用平台节流：连续多条百度链接密集探针（panCrawl 主循环逐结果 / treeRefresh 逐行刷）
 * 极易触发风控（安全验证页/骨架页比例骤升，2026-11-05 港片批次实测 5 条仅 1 条建树成功）。
 * 进程级最小间隔：距上次百度探测不足 BAIDU_PROBE_MIN_INTERVAL_MS 时等待补足。
 */
const BAIDU_PROBE_MIN_INTERVAL_MS = 4000
let lastBaiduProbeAt = 0
async function baiduPlatformThrottle(): Promise<void> {
  const wait = lastBaiduProbeAt + BAIDU_PROBE_MIN_INTERVAL_MS - Date.now()
  if (wait > 0) await sleep(wait)
  lastBaiduProbeAt = Date.now()
}
/** 建树未成功的统一可观测出口：探针 reason 只有走到这里才浮出水面（否则诊断黑洞） */
function logNoTree(url: string, reason: string | null): void {
  detailOnlyLogger.warn(`[BaiduProbe] 建树未成功: ...${String(url).slice(-24)} reason=${reason || '（无）'}`)
}

/** 每分享独立 cookie 会话：Node fetch 不自动管 cookie，全程收发 set-cookie */
class BaiduCookieJar {
  private store = new Map<string, string>()
  collect(res: Response) {
    for (const sc of (res.headers as any).getSetCookie?.() || []) {
      const [pair] = sc.split(';')
      const eq = pair.indexOf('=')
      if (eq > 0) {
        const name = pair.slice(0, eq).trim()
        const value = pair.slice(eq + 1).trim()
        // 空值 cookie 不入库：302 链上会下发 PANPSC=（空），带着它 verify 会 errno=2（2026-09-08 实测）
        if (!value) {
          this.store.delete(name)
          continue
        }
        this.store.set(name, value)
      }
    }
  }
  header(): string {
    return [...this.store.entries()].map(([k, v]) => `${k}=${v}`).join('; ')
  }
  /** 跨会话注入单条 cookie（如把 verify 会话的 BDCLND 搬回主会话） */
  set(name: string, value: string) {
    this.store.set(name, value)
  }
  /** 整体接管另一会话的全部 cookie（verify 成功后切换到该会话） */
  adopt(other: BaiduCookieJar) {
    for (const [k, v] of other.store.entries()) this.store.set(k, v)
  }
  get(name: string): string | undefined {
    return this.store.get(name)
  }
}

/** surl 提取：/s/1abc123 → abc123（短链开头 1 是固定前缀不是数据） */
function extractSurl(url: string): string | null {
  return url.match(/pan\.baidu\.com\/s\/1?([A-Za-z0-9_-]+)/)?.[1] || null
}

/**
 * yunData 凭据提取（2026-12-08 兼容百度双页面格式）
 * - 旧格式（09-03 实测）：`shareid:"21912669414"` / `share_uk:"1103309065356"`（键不带引号、值带引号）
 * - 新格式（12-08 实测，线上多数样本）：`"shareid":40127588149` / `"share_uk":"3022620674"`（键带引号、值可能裸数字）
 * 旧正则 /shareid:"([^"]+)"/ 在新格式下恒 miss，导致"分享页可达但缺 shareid/uk 未建树"批量堆积；
 * 现统一按 JSON 形态宽松匹配：键可有可无引号，冒号两侧允许空白，值取数字。
 */
function extractShareKeys(html: string): { shareid: string | null; uk: string | null } {
  const shareid = html.match(/["']?shareid["']?\s*:\s*["']?(\d+)/)?.[1] || null
  const uk = html.match(/["']?share_uk["']?\s*:\s*["']?(\d+)/)?.[1] || null
  return { shareid, uk }
}

function baiduCleanTitle(pageTitle: string): string {
  return stripReleaseNoise(pageTitle.replace(/_?免费高速下载.*$|_-?百度网盘.*$/, '').trim())
}

/** 递归建树上下文（约束同夸克/阿里，深度上限按用户决策放宽） */
interface BaiduTreeContext {
  jar: BaiduCookieJar
  shareid: string
  uk: string
  referer: string
  fetchImpl: typeof fetch
  deadline: number
  intervalMs: number
  maxDepth: number
  maxEntries: number
  pageSize: number
  entryCount: number
  truncated: boolean
}

/** 带 jar 的 GET；预算内限时；网络错误抛出由上层归 ERROR */
async function jarGet(ctx: BaiduTreeContext, url: string, timeoutMs: number): Promise<Response> {
  const remaining = ctx.deadline - Date.now()
  if (remaining < 1500) throw new Error('探测预算耗尽')
  const res = await requestWithTimeout(
    url,
    {
      headers: {
        'user-agent': DESKTOP_UA,
        'accept-language': 'zh-CN,zh;q=0.9',
        accept: 'application/json',
        'accept-encoding': 'identity',  // undici 默认接 br/gzip 解压在百度响应上偶发 Z_DATA_ERROR；强制明文（2026-10-14 实测）
        // ⚠️ referer 必须写进 headers：RequestInit 顶层 referer 会被 undici 丢弃，
        // 百度接口缺 Referer 一律回 errno=2（伪"分享失效"，2026-09-08 实测归因）
        referer: ctx.referer,
        ...(ctx.jar.header() ? { cookie: ctx.jar.header() } : {}),
      },
    } as RequestInit,
    Math.min(timeoutMs, remaining),
    ctx.fetchImpl,
  )
  ctx.jar.collect(res)
  return res
}

/** 列指定目录一层（含分页）；非 0 errno 抛错由调用方决定降级策略 */
async function baiduListDir(ctx: BaiduTreeContext, dir: string, page: number): Promise<{ list: any[]; title: string | null }> {
  const isRoot = dir === '/'
  const u =
    `https://pan.baidu.com/share/list?shareid=${ctx.shareid}&uk=${ctx.uk}` +
    `&page=${page}&num=${ctx.pageSize}&dir=${encodeURIComponent(dir)}${isRoot ? '&root=1' : ''}`
  const res = await jarGet(ctx, u, 8000)
  const data: any = await res.json().catch(() => null)
  if (!data || data.errno !== 0 || !Array.isArray(data.list)) {
    const err = new Error(`listDir(${dir}) errno=${data?.errno ?? '非JSON'}`) as Error & { errno?: number }
    err.errno = data?.errno
    throw err
  }
  // /share/list 的 title 末段是真实资源名（比页面 title 可信）
  const title = typeof data.title === 'string' && data.title ? data.title : null
  return { list: data.list, title }
}

/** isdir=1 的条目用其 path 递归向下，直到自然到底（深度/条目/预算超限标 truncated） */
async function baiduBuildNode(ctx: BaiduTreeContext, dir: string, depth: number): Promise<{ nodes: FileTreeNode[]; dirTitle: string | null }> {
  const nodes: FileTreeNode[] = []
  let dirTitle: string | null = null
  let page = 1
  for (;;) {
    let list: any[]
    try {
      const r = await baiduListDir(ctx, dir, page)
      list = r.list
      if (!dirTitle) dirTitle = r.title
    } catch (e: any) {
      // 目录列表被拒（-21 处罚态等）：该层置空但不中断整树，truncated 如实标记
      if (depth === 0) throw e // 根层被拒整树不可信，交上层降级
      ctx.truncated = true
      break
    }
    for (const f of list) {
      if (ctx.entryCount >= ctx.maxEntries || Date.now() > ctx.deadline - 1500) {
        ctx.truncated = true
        return { nodes, dirTitle }
      }
      ctx.entryCount += 1
      const name: string = String(f.server_filename || f.filename || '(未命名)')
      const isDir = String(f.isdir) === '1'
      if (isDir) {
        if (depth < ctx.maxDepth) {
          await sleep(ctx.intervalMs)
          const sub = await baiduBuildNode(ctx, String(f.path || `${dir}/${name}`.replace(/\/+$/, '')), depth + 1)
          nodes.push({ name, type: 'dir', children: sub.nodes })
          if (sub.dirTitle && depth === 0) dirTitle = sub.dirTitle
        } else {
          ctx.truncated = true // 深度到顶未展开（maxDepth 足够大时不应发生）
          nodes.push({ name, type: 'dir' })
        }
      } else {
        const size = Number(f.size)
        nodes.push({ name, type: 'file', ...(Number.isFinite(size) && size > 0 ? { size } : {}) })
      }
    }
    // 分页终止：条目数 < num 说明到底了（/share/list 无 total 字段）
    if (list.length < ctx.pageSize) break
    page += 1
    await sleep(ctx.intervalMs)
  }
  return { nodes, dirTitle }
}


/**
 * 百度「干净会话 init → verify」公共段（baiduProbe ② 与 verifyBaiduPasscode ② 双写收编）。
 * 关键实测结论（2026-09-08）：必须用全新会话走 init → verify，
 * 复用第①步 302 链收下的 cookie 会触发 verify errno=2（百度按会话行为风控）。
 * errno 阶梯与 baiduProbe/verifyBaiduPasscode 原语义逐条对齐：
 *   ok=errno 0 且拿到 BDCLND / wrong-code=-9,-6 / need-code=-12 /
 *   invalid=105,2,4 / error=频控-20,-62、非 JSON、缺 BDCLND、其余 errno
 */
async function initAndVerifyBaidu(
  surl: string,
  passcode: string,
  timeoutMs: number,
  fetchImpl: typeof fetch
): Promise<{ verdict: 'ok' | 'wrong-code' | 'need-code' | 'invalid' | 'error'; message: string; verifyJar: BaiduCookieJar }> {
  const verifyJar = new BaiduCookieJar()
  try {
    const initRes = await requestWithTimeout(
      `https://pan.baidu.com/share/init?surl=${surl}`,
      { headers: { 'user-agent': DESKTOP_UA, accept: 'text/html', 'accept-encoding': 'identity' } },  // undici 默认解压在百度响应上偶发 Z_DATA_ERROR（2026-10-14 实测）
      timeoutMs,
      fetchImpl,
    )
    verifyJar.collect(initRes)
    await initRes.arrayBuffer()
  } catch { /* init 页失败不阻塞，verify 可能仍可用 */ }
  const vres = await requestWithTimeout(
    `https://pan.baidu.com/share/verify?surl=${surl}&t=${Date.now()}`,
    {
      method: 'POST',
      headers: {
        'user-agent': DESKTOP_UA,
        'content-type': 'application/x-www-form-urlencoded',
        'accept-encoding': 'identity',  // undici 默认解压在百度响应上偶发 Z_DATA_ERROR（2026-10-14 实测）
        referer: `https://pan.baidu.com/s/1${surl}`,
        ...(verifyJar.header() ? { cookie: verifyJar.header() } : {}),
      },
      body: `pwd=${encodeURIComponent(passcode)}`,
    },
    timeoutMs,
    fetchImpl,
  )
  verifyJar.collect(vres)
  const vj: any = await vres.json().catch(() => null)
  if (!vj) return { verdict: 'error', message: '百度 verify 响应非 JSON', verifyJar }
  if (vj.errno === 0 && verifyJar.get('BDCLND')) return { verdict: 'ok', message: '提取码正确', verifyJar }
  if (vj.errno === -9 || vj.errno === -6) return { verdict: 'wrong-code', message: '百度接口: 提取码错误', verifyJar }
  if (vj.errno === -12) return { verdict: 'need-code', message: '百度接口: 需要提取码', verifyJar }
  if (vj.errno === -20 || vj.errno === -62) return { verdict: 'error', message: '百度接口触发频控/安全验证', verifyJar }
  if (vj.errno === 105 || vj.errno === 2 || vj.errno === 4) return { verdict: 'invalid', message: `百度接口: 分享失效(errno ${vj.errno})`, verifyJar }
  return { verdict: 'error', message: `百度 verify errno=${vj.errno}`, verifyJar }
}

export async function baiduProbe(url: string, opts: ProberProbeOptions): Promise<ProberProbeResult> {
  const startedAt = Date.now()
  // 约束（maxDepth 100 递归到底 / maxEntries 2000 / budget 30s）由分发层统一注入（probeLimits.ts）
  const fail = (linkStatus: ProberProbeResult['linkStatus'], reason: string): ProberProbeResult => ({
    linkStatus, reason, title: null, fileCount: null, tree: null, totalSize: null, truncated: false, elapsedMs: Date.now() - startedAt,
  })
  const surl = extractSurl(url)
  if (!surl) return fail(LINK_STATUS.ERROR, '百度链接无法解析 surl')
  await baiduPlatformThrottle()

  const jar = new BaiduCookieJar()
  const passcode = (opts.extractCode || '').trim()

  // ① 先摸一次分享页（无码直出内容页；有码 302 到 init 页）
  const firstRes = await requestWithTimeout(
    url,
    { headers: { 'user-agent': DESKTOP_UA, accept: 'text/html,application/xhtml+xml', 'accept-encoding': 'identity' }, redirect: 'follow' },  // undici 默认解压在百度响应上偶发 Z_DATA_ERROR（2026-10-14 实测）
    opts.budgetMs,
    opts.fetchImpl || fetch,
  )
  jar.collect(firstRes)
  if (firstRes.status === 404 || firstRes.status === 410) {
    return fail(LINK_STATUS.INVALID, `HTTP ${firstRes.status}`)
  }
  let html = await firstRes.text()

  // ② 需提取码：用全新会话走 init → verify 换 BDCLND，再重取内容页。
  //    关键（2026-09-08 归因实测）：复用第①步 302 链收下的 cookie 会触发 verify errno=2
  //    （重放原请求都成功，仅先带该会话 cookie 才失败，百度按会话行为风控）；
  //    09-03 demo backfill 的成功链路 = 干净会话 init → verify，这里对齐
  if (/share\/init|请输入提取码|输入提取码/.test(firstRes.url + html.slice(0, 2000))) {
    if (!passcode) return fail(LINK_STATUS.VALID, '分享存在（需提取码，未提供）')
    const { verdict, message, verifyJar } = await initAndVerifyBaidu(surl, passcode, opts.budgetMs, opts.fetchImpl || fetch)
    if (verdict === 'wrong-code') return fail(LINK_STATUS.INVALID, message)
    if (verdict === 'invalid') return fail(LINK_STATUS.INVALID, message)
    // need-code / error → ERROR 不误杀（need-code 带码仍被拒属异常态，保守不判死）
    if (verdict !== 'ok') return fail(LINK_STATUS.ERROR, message)

    // 内容页重取：整体切到 verify 会话（demo backfill 同构：init→verify→内容页→list 全程同一 jar；
    // 混搭"主 jar + BDCLND"会拿到 JS 骨架页，页面缺 shareid/uk，2026-09-08 实测 2/10）
    // 2026-11-05 强化：verify 后的内容页是骨架页高发点（港片批次 4/5 条在此折损）——退避重试 3 次取完整页
    await sleep(300)
    jar.adopt(verifyJar)
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt > 0) await sleep([1200, 2500, 4000][attempt - 1])
      const pageRes = await requestWithTimeout(
        url,
        { headers: { 'user-agent': DESKTOP_UA, 'accept-encoding': 'identity', ...(jar.header() ? { cookie: jar.header() } : {}) }, redirect: 'follow' },  // identity 防 Z_DATA_ERROR
        opts.budgetMs,
        opts.fetchImpl || fetch,
      )
      jar.collect(pageRes)
      if (pageRes.status === 404 || pageRes.status === 410) return fail(LINK_STATUS.INVALID, `HTTP ${pageRes.status}`)
      html = await pageRes.text()
      // 完整页（含 shareid/uk 或非 init 形态）即可提前收工；骨架/风控页继续退避重取
      // 2026-12-08：改用 extractShareKeys 兼容百度新页面格式（旧正则只认 shareid:" 形态）
      const probeKeys = extractShareKeys(html.slice(0, 40000))
      if (probeKeys.shareid && probeKeys.uk && !/wappass|百度安全验证/.test(html.slice(0, 2000))) break
    }
  }

  // ③ 失效文案分级判定（title 宽松；正文仅长特异文案，防 JS bundle 普通字符串误杀）
  const pageTitle = html.match(/<title[^>]*>([^<]{1,200})<\/title>/i)?.[1]?.trim() || ''
  const invalidTextsInTitle = ['分享的文件已经被取消', '分享的文件已经被删除', '你访问的页面不存在', '分享不存在', '链接不存在', '此链接分享内容因涉嫌违规', '内容违规']
  const invalidTextsInBody = ['分享的文件已经被取消', '分享的文件已经被删除', '此链接分享内容因涉嫌违规']
  const invalidHit = invalidTextsInTitle.find(t => pageTitle.includes(t)) || invalidTextsInBody.find(t => html.includes(t))
  if (invalidHit) return fail(LINK_STATUS.INVALID, `命中失效文案「${invalidHit}」`)
  if (/wappass|百度安全验证/.test(html.slice(0, 3000))) {
    // 风控弹页退避重试一次（安全验证多为短窗口触发，5s 后同会话重取常可过；仍弹才判 ERROR）
    await sleep(5000)
    const retryRes = await requestWithTimeout(
      url,
      { headers: { 'user-agent': DESKTOP_UA, 'accept-encoding': 'identity', ...(jar.header() ? { cookie: jar.header() } : {}) }, redirect: 'follow' },
      opts.budgetMs,
      opts.fetchImpl || fetch,
    )
    jar.collect(retryRes)
    html = await retryRes.text()
    if (/wappass|百度安全验证/.test(html.slice(0, 3000))) return fail(LINK_STATUS.ERROR, '触发安全验证，无法判定')
  }

  const title = baiduCleanTitle(pageTitle) || null

  // ④ 列目录凭据（yunData 内嵌字段，demo step2 验证）
  // 2026-12-08 兼容双格式：旧页 shareid:"xxx" / 新页 "shareid":123，"share_uk":"123"
  let { shareid, uk } = extractShareKeys(html)
  // 百度分享页 SSR 间歇波动：同一链接时而返回完整页时而 JS 骨架页（无 shareid/uk，
  // 2026-09-08 实测同链三测两稳一降）。2026-11-05 强化：退避重试 2 次（1.2s/3s），命中完整页即可建树
  if ((!shareid || !uk) && opts.fetchTree) {
    for (const backoff of [1200, 3000]) {
      await sleep(backoff)
      try {
        const retryRes = await requestWithTimeout(
          url,
          { headers: { 'user-agent': DESKTOP_UA, 'accept-encoding': 'identity', ...(jar.header() ? { cookie: jar.header() } : {}) }, redirect: 'follow' },  // identity 防 Z_DATA_ERROR
          opts.budgetMs,
          opts.fetchImpl || fetch,
        )
        jar.collect(retryRes)
        if (retryRes.ok) {
          const retryHtml = await retryRes.text()
          const retryTitle = retryHtml.match(/<title[^>]*>([^<]{1,200})<\/title>/i)?.[1]?.trim() || ''
          const retryInvalid = invalidTextsInBody.find(t => retryHtml.includes(t))
          if (!retryInvalid && !retryTitle.includes('请输入提取码')) {
            html = retryHtml
            const retryKeys = extractShareKeys(retryHtml)
            shareid = retryKeys.shareid
            uk = retryKeys.uk
            if (shareid && uk) break
          }
        }
      } catch { /* 骨架页重试失败走原降级 */ }
    }
  }
  if (!shareid || !uk) {
    // 无凭据（JS 骨架页等）：链接有效但树拿不到，保持旧行为 VALID + title
    logNoTree(url, '分享页可达但缺 shareid/uk（骨架页/风控，多重退避后仍未取得）')
    return {
      linkStatus: LINK_STATUS.VALID,
      reason: '百度分享页可达（title 已提取，页面缺 shareid/uk 未建树）',
      title, fileCount: null, tree: null, totalSize: null, truncated: false,
      elapsedMs: Date.now() - startedAt,
    }
  }

  if (!opts.fetchTree) {
    return { linkStatus: LINK_STATUS.VALID, reason: '百度分享页可达（title 已提取）', title, fileCount: null, tree: null, totalSize: null, truncated: false, elapsedMs: Date.now() - startedAt }
  }

  // ⑤ /share/list 递归建树（demo step3 验证链路）
  const ctx: BaiduTreeContext = {
    jar,
    shareid,
    uk,
    referer: url,
    fetchImpl: opts.fetchImpl || fetch,
    deadline: startedAt + opts.budgetMs,
    intervalMs: opts.requestIntervalMs,
    maxDepth: opts.maxDepth,
    maxEntries: opts.maxEntries,
    pageSize: Math.max(20, Math.min(100, opts.pageSize * 2)),
    entryCount: 0,
    truncated: false,
  }

  let children: FileTreeNode[] | null = null
  let listTitle: string | null = null
  try {
    const root = await baiduBuildNode(ctx, '/', 0)
    children = root.nodes
    listTitle = root.dirTitle
  } catch (e: any) {
    // 根列表被拒（-21 处罚态等）：分享解锁了但列表不可见 → 不误杀，VALID 无树
    logNoTree(url, `列表被拒（${String(e?.message || e).slice(0, 80)}）`)
    return {
      linkStatus: LINK_STATUS.VALID,
      reason: `百度列表被拒未建树（${String(e?.message || e).slice(0, 80)}）`,
      title, fileCount: null, tree: null, totalSize: null, truncated: false,
      elapsedMs: Date.now() - startedAt,
    }
  }

  // 树根名优先 /share/list title 末段（真实资源名，防爬混淆前会带路径层级）
  // 根层唯一文件直接作树根，不包合成目录壳（与夸克/阿里 2026-10-09 对齐）
  const realTitle = listTitle?.split('/').filter(Boolean).pop() || title
  const rootChildren = children || []
  const tree: FileTreeNode = composeTreeRoot(rootChildren, realTitle || '')
  return {
    linkStatus: LINK_STATUS.VALID,
    reason: '百度分享递归建树成功',
    title: realTitle,
    fileCount: ctx.entryCount,
    tree,
    totalSize: ctx.truncated ? null : sumFileSize(rootChildren),
    truncated: ctx.truncated,
    elapsedMs: Date.now() - startedAt,
  }
}
