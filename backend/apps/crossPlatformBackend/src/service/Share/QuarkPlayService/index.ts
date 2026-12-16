/**
 * 夸克分享视频在线播放服务（2026-10-06，转存直链方案）
 *
 * 实测结论（.temp/quark-play 全链路探测）：
 * - sharepage/preview（m3u8）对分享文件一律 41020「转存文件token校验异常」——该接口语义是
 *   「已转存到自己网盘的文件」预览，分享文件直接调必 403（带有效超级会员 cookie 同样 41020）
 * - OpenList（AList 系）夸克驱动同款结论：分享文件无直连播放接口，需转存后走自己网盘的
 *   /file/download（POST {fids} → 原画 mp4 直链，Range 206 支持拖动）
 * - 直链 content-type=video/mp4，浏览器 <video> 原生可播，无需 hls.js、后端零代理流量
 *
 * 链路：cron_config quark_play_cookie → token → 树祖先链定位 fid（新鲜 share_fid_token）
 *      → 转存到「AI播放预览缓存」目录（同名复用不重复转存）→ /file/download → 原画直链
 * 附带：cookie 轮换保活——每次响应下发的新 __puus/__pus 写回 cron_config（OpenList 同款做法，
 *      夸克会定期轮换 cookie，不回写则快照快速失效）
 */

import CronConfigRepository from '@/repository/CronConfigRepository'
import { randomUUID } from 'node:crypto'
import ShareRepository from '@/repository/ShareRepository'
import { BusinessError } from '@behind/utils'
import { requestWithTimeout } from '@/utils/httpFetch'
import { error as logError } from '@/config/log4j'
import type { FileTreeNode } from '@/schema/share/Share'
import type Share from '@/schema/share/Share'
import { SHARE_STATUS } from '@/config/shareEnums'

const CONFIG_KEY = 'quark_play_cookie'
const CACHE_DIR_KEY = 'quark_play_cache_dir'
const CACHE_DIR_NAME = 'AI播放预览缓存'
const LIMITS_KEY = 'quark_play_limits'
const GB = 1024 ** 3
/** 在线播放转存限额（2026-12-12 匿名播放开放配套）：
 *  - maxFileBytes：公开播单单文件上限（默认 4GB）——高于此值转存+代理流量都不可控
 *  - cacheLimitBytes：播放缓存目录总量上限（默认 80GB），超出按 LRU 删最旧分享目录
 *  - minFreeBytes：网盘保留空间（默认 20GB），不足则拒绝转存，避免把网盘写满
 *  - maxAgeDays：缓存保留天数（默认 7 天），每日保活任务顺带清理
 * 可用 cron_config.quark_play_limits 覆盖（JSON）。 */
export interface QuarkPlayLimits {
  maxFileBytes: number
  cacheLimitBytes: number
  minFreeBytes: number
  maxAgeDays: number
}
const DEFAULT_LIMITS: QuarkPlayLimits = {
  maxFileBytes: 60 * GB,
  cacheLimitBytes: 120 * GB,
  minFreeBytes: 20 * GB,
  maxAgeDays: 7
}
let limitsCache: { at: number; value: QuarkPlayLimits } | null = null
/** 夸克客户端 UA（OpenList 同款）：download 直链接口校验平台——网页 UA 对大文件报
 *  download file size limit（引导用客户端），客户端 UA 无限制（2026-10-06 实测对照） */
const QUARK_CLIENT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) quark-cloud-drive/2.5.20 Chrome/100.0.4896.160 Electron/18.3.5.4-b478491100 Safari/537.36 Channel/pckk_other_ch'

export interface QuarkPlayCookieConfig {
  /** 夸克网页版登录 cookie 整串（__puus/__pus 等），从浏览器 F12 复制 */
  cookie: string
}

interface QuarkShareEntry {
  fid: string
  file_name: string
  share_fid_token?: string
  dir?: boolean
  size?: number
  duration?: number
}

export interface QuarkPlayUrl {
  /** 播放地址（夸克 CDN 原画直链，video/mp4；浏览器登录夸克时自动携带凭据直连，
   *  video 需 referrerpolicy=no-referrer——CDN 校验 Referer） */
  directUrl: string
  /** 后端流代理端点（浏览器直连 CDN 失败时 onError 降级用） */
  proxyUrl: string
  /** 文件名 */
  name: string
  /** 视频时长（秒，列表接口直出） */
  duration: number | null
  /** 画质（直链即原画） */
  resolution: string | null
}

/** 播放流票据：play-url 下发票据，play-stream 校验后从直链拉流。
 *  2026-12-12 延长到 6 小时：原 5 分钟窗口会让长片播放超过 5 分钟后的拖动/续传请求全部 403。 */
const streamTickets = new Map<string, { shareId: string; fid: string; exp: number }>()
const STREAM_TICKET_MS = 6 * 60 * 60 * 1000

// ---- 夸克开放接口端点常量（审查 2026-10-08 F6：原 8+ 处裸 URL 收敛）----
// 三台主机分工：drive-pc 常规读写 / drive-h 分享 token / drive 直链下载；公共参数与 referer 全端点一致
const QUARK_API_PC = 'https://drive-pc.quark.cn/1/clouddrive'
const QUARK_API_SHARE_TOKEN = 'https://drive-h.quark.cn/1/clouddrive/share/sharepage/token?pr=ucpro&fr=pc'
const QUARK_API_DOWNLOAD = 'https://drive.quark.cn/1/clouddrive/file/download?pr=ucpro&fr=pc'
const QUARK_COMMON_QS = 'pr=ucpro&fr=pc'
const VIDEO_EXT = /\.(mp4|mkv|avi|rmvb|rm|wmv|mpg|mpeg|flv|mov|m2ts|ts|webm|vob|iso)$/i
const QUARK_REFERER = 'https://pan.quark.cn/'
// 转存任务轮询与重试节奏（审查 2026-10-08 F8）
const SAVE_TASK_FIRST_DELAY_MS = 1500
const SAVE_TASK_RETRY_MS = 3000
const DIRECT_URL_FETCH_TIMEOUT_MS = 12 * 60 * 60 * 1000

export function issueStreamTicket(shareId: string, fid: string): string {
  const token = randomUUID()
  streamTickets.set(token, { shareId, fid, exp: Date.now() + STREAM_TICKET_MS })
  for (const [k, v] of streamTickets) if (v.exp < Date.now()) streamTickets.delete(k)
  return token
}

export function takeStreamTicket(token: string): { shareId: string; fid: string } | null {
  const t = streamTickets.get(token)
  if (!t || t.exp < Date.now()) return null
  return { shareId: t.shareId, fid: t.fid }
}

/** cookie 轮换态（进程内；夸克接口响应会下发新 __puus/__pus——滑动续期，捕获后回写配置保活） */
let liveCookie = ''
let cookieDirty = false

async function loadCookie(): Promise<string> {
  if (liveCookie) return liveCookie
  const config = await new CronConfigRepository().getJson<QuarkPlayCookieConfig>(CONFIG_KEY, { cookie: '' })
  if (!config.cookie) {
    throw new BusinessError('夸克播放未配置登录 cookie：请在「系统设置 → 夸克播放配置」粘贴夸克网页版 cookie')
  }
  liveCookie = config.cookie
  return liveCookie
}

/** 夸克接口统一请求（带登录 cookie；捕获响应下发的 __puus/__pus 轮换） */
async function quarkApi(url: string, init: RequestInit): Promise<any> {
  const cookie = await loadCookie()
  const res = await requestWithTimeout(
    url,
    {
      ...init,
      headers: {
        'user-agent': QUARK_CLIENT_UA,
        referer: QUARK_REFERER,
        accept: 'application/json, text/plain, */*',
        cookie,
        ...(init.headers as Record<string, string> | undefined),
      },
    },
    30_000
  )
  const setCookies = (res.headers as any).getSetCookie?.() ?? []
  // 滑动续期：夸克响应会下发新 __puus/__pus（旧值随服务端轮换失效）——捕获回写配置保活。
  // 这是 cookie「长久有效」的机制本身：持续使用+回写 = 持续续期（AList/QuarkPanTool 同款做法）。
  // 与浏览器会话的关系：各自独立续期、互不影响（夸克允许多端会话并行）
  for (const sc of setCookies) {
    const m = /^(?:\.)?(__puus|__pus)=([^;]*)/.exec(sc)
    if (m) {
      const re = new RegExp(`(^|;\\s*)${m[1]}=[^;]*`)
      liveCookie = re.test(liveCookie) ? liveCookie.replace(re, `$1${m[1]}=${m[2]}`) : `${liveCookie}; ${m[1]}=${m[2]}`
      cookieDirty = true
    }
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null)
    if (body && typeof body === 'object' && body.code !== undefined) return body
    throw new BusinessError(`夸克接口 HTTP ${res.status}`)
  }
  return res.json()
}

/** cookie 轮换回写（播放/保活流程结束调用）——保持配置 cookie 为最新续期态，长久有效 */
async function flushCookie(): Promise<void> {
  if (!cookieDirty || !liveCookie) return
  cookieDirty = false
  try {
    await new CronConfigRepository().setJson(CONFIG_KEY, { cookie: liveCookie } satisfies QuarkPlayCookieConfig, '夸克在线播放登录 cookie（QuarkPlayService）')
  } catch (e) {
    logError(`[QuarkPlay] cookie 轮换回写失败: ${(e as Error).message}`)
  }
}

/** cookie 保活：轻量调一次 member 接口触发滑动续期（保活定时任务调用） */
export async function keepAliveCookie(): Promise<{ ok: boolean; memberType: string | null }> {
  try {
    await loadCookie()
    const json = await quarkApi(`${QUARK_API_PC}/member?${QUARK_COMMON_QS}&fetch_subscribe=true`, { method: 'GET' })
    void flushCookie()
    const ok = json?.code === 0
    return { ok, memberType: ok ? String(json?.data?.member_type ?? '') : null }
  } catch (e) {
    logError(`[QuarkPlay] cookie 保活失败: ${(e as Error).message}`)
    void flushCookie()
    return { ok: false, memberType: null }
  }
}

/** token → stoken（passcode 传提取码，无码传空串） */
async function fetchStoken(pwdId: string, passcode: string): Promise<string> {
  const json = await quarkApi(
    QUARK_API_SHARE_TOKEN,
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pwd_id: pwdId, passcode }) }
  )
  if (json?.code !== 0) {
    throw new BusinessError(Number(json?.code) === 41008 ? '该分享需要提取码且资源未记录提取码' : `夸克 token 接口失败: ${json?.message || `code ${json?.code}`}`)
  }
  const stoken = String(json?.data?.stoken || '')
  if (!stoken) throw new BusinessError('夸克 token 接口未返回 stoken')
  return stoken
}

/** 列分享指定目录一层（分页拉全；找到目标即提前止页） */
async function listDirAll(pwdId: string, stoken: string, pdirFid: string, hit?: (entry: QuarkShareEntry) => boolean): Promise<QuarkShareEntry[]> {
  const all: QuarkShareEntry[] = []
  for (let page = 1; page <= 50; page += 1) {
    const params = new URLSearchParams({
      pr: 'ucpro', fr: 'pc', pwd_id: pwdId, stoken, pdir_fid: pdirFid,
      _page: String(page), _size: '100', _fetch_banner: '0', _fetch_share: '1', _fetch_total: '1',
      _sort: 'file_type:asc,file_name:asc',
    })
    const json = await quarkApi(`${QUARK_API_PC}/share/sharepage/detail?${params}`, { method: 'GET' })
    if (json?.code !== 0) throw new BusinessError(`夸克目录接口失败: ${json?.message || `code ${json?.code}`}`)
    const list: QuarkShareEntry[] = json?.data?.list || []
    all.push(...list)
    const total = Number(json?.data?.metadata?._total ?? 0)
    if (hit && list.some(hit)) break
    if (list.length === 0 || all.length >= total) break
  }
  return all
}

/** 在树中按 fid 找节点，返回根→目标的父目录 fid 链（不含目标自身）。
 *  树根是合成节点（quarkProber 只给 name/type/children，无 fid）——无 fid 的目录不进链，
 *  合成根的 children 即 pdir_fid='0' 那一层列表。 */
function findAncestorFidChain(root: FileTreeNode, fid: string): string[] {
  const walk = (node: FileTreeNode, chain: string[]): string[] | null => {
    if (node.fid === fid) return chain
    const nextChain = node.type === 'dir' && node.fid ? [...chain, String(node.fid)] : chain
    for (const child of node.children ?? []) {
      const hit = walk(child, nextChain)
      if (hit) return hit
    }
    return null
  }
  return walk(root, [])
}

/** 读转存限额（cron_config 可覆盖；进程内缓存 60s） */
export async function getQuarkPlayLimits(): Promise<QuarkPlayLimits> {
  if (limitsCache && Date.now() - limitsCache.at < 60_000) return limitsCache.value
  let value = DEFAULT_LIMITS
  try {
    const repo = new CronConfigRepository()
    const saved = await repo.getJson<Partial<QuarkPlayLimits>>(LIMITS_KEY, {})
    value = {
      maxFileBytes: Math.max(512 * 1024 * 1024, Number(saved.maxFileBytes) || DEFAULT_LIMITS.maxFileBytes),
      cacheLimitBytes: Math.max(1024 ** 3, Number(saved.cacheLimitBytes) || DEFAULT_LIMITS.cacheLimitBytes),
      minFreeBytes: Math.max(0, Number(saved.minFreeBytes ?? DEFAULT_LIMITS.minFreeBytes)),
      maxAgeDays: Math.max(1, Number(saved.maxAgeDays) || DEFAULT_LIMITS.maxAgeDays)
    }
  } catch {
    value = DEFAULT_LIMITS
  }
  limitsCache = { at: Date.now(), value }
  return value
}

function fmtGB(bytes: number): string {
  return `${(Number(bytes) / GB).toFixed(1)}GB`
}

/** 网盘容量（member 接口 total_capacity/use_capacity，10 分钟缓存） */
let memberUsageCache: { at: number; total: number; used: number } | null = null
async function getDriveUsage(): Promise<{ total: number; used: number }> {
  if (memberUsageCache && Date.now() - memberUsageCache.at < 10 * 60_000) return memberUsageCache
  const json = await quarkApi(`${QUARK_API_PC}/member?${QUARK_COMMON_QS}`, { method: 'GET' })
  if (json?.code !== 0) throw new BusinessError(`读取网盘容量失败: ${json?.message || `code ${json?.code}`}`)
  const total = Number(json?.data?.total_capacity ?? 0)
  const used = Number(json?.data?.use_capacity ?? 0)
  memberUsageCache = { at: Date.now(), total, used }
  return { total, used }
}

/** 转存前容量闸门：剩余空间 < 需要空间 + 保留空间则拒绝（匿名开放后防网盘写满） */
async function assertDriveCapacity(needBytes: number, limits: QuarkPlayLimits): Promise<void> {
  if (!Number.isFinite(needBytes) || needBytes <= 0) return
  const { total, used } = await getDriveUsage()
  if (!total) return
  const free = total - used
  if (free < needBytes + limits.minFreeBytes) {
    throw new BusinessError(
      `网盘剩余空间不足：需 ${fmtGB(needBytes)} + 保留 ${fmtGB(limits.minFreeBytes)}，当前仅剩 ${fmtGB(free)}`
    )
  }
}

/** 删除自己网盘文件/目录（只允许缓存目录内调用点使用；夸克删除接口） */
async function deleteOwnEntry(fid: string): Promise<void> {
  const json = await quarkApi(`${QUARK_API_PC}/file/delete?${QUARK_COMMON_QS}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    // 夸克新版删除接口只接受 filelist（fid 自带目录信息）；带 current_dir_fid 会报「不能同时存在值」
    body: JSON.stringify({ filelist: [fid] })
  })
  if (json?.code !== 0) throw new BusinessError(`删除缓存失败: ${json?.message || `code ${json?.code}`}`)
}

interface CacheEntryLite extends QuarkShareEntry {
  updated_at?: number
}

/** 播放缓存目录用量（根目录文件 + 一级分享子目录；子目录数受单文件上限约束不会爆炸） */
async function getCacheUsage(rootFid: string): Promise<{ totalBytes: number; entries: CacheEntryLite[] }> {
  const roots = (await listOwnDir(rootFid)) as CacheEntryLite[]
  let total = 0
  for (const e of roots) {
    if (e.dir) {
      const children = (await listOwnDir(String(e.fid))) as CacheEntryLite[]
      total += children.reduce((sum, c) => sum + (c.dir ? 0 : Number(c.size || 0)), 0)
    } else {
      total += Number(e.size || 0)
    }
  }
  return { totalBytes: total, entries: roots }
}

/** 缓存总量超限时按最旧（updated_at）淘汰整个分享子目录/文件，直到能放下新文件 */
async function evictCacheIfNeeded(rootFid: string, needBytes: number, limits: QuarkPlayLimits, excludeFid?: string): Promise<void> {
  const usage = await getCacheUsage(rootFid)
  if (usage.totalBytes + needBytes <= limits.cacheLimitBytes) return
  const sorted = [...usage.entries].sort((a, b) => Number(a.updated_at || 0) - Number(b.updated_at || 0))
  let total = usage.totalBytes
  for (const e of sorted) {
    if (total + needBytes <= limits.cacheLimitBytes) break
    if (excludeFid && String(e.fid) === excludeFid) continue
    let freed = Number(e.size || 0)
    if (e.dir) {
      const children = (await listOwnDir(String(e.fid))) as CacheEntryLite[]
      freed = children.reduce((sum, c) => sum + (c.dir ? 0 : Number(c.size || 0)), 0)
    }
    try {
      await deleteOwnEntry(String(e.fid))
      total -= freed
    } catch (err) {
      logError(`[QuarkPlay] 缓存淘汰失败 ${String(e.file_name)}: ${(err as Error).message}`)
    }
  }
  if (total + needBytes > limits.cacheLimitBytes) {
    throw new BusinessError(`播放缓存已达上限 ${fmtGB(limits.cacheLimitBytes)}，暂时无法转存新文件，请稍后再试`)
  }
}

/** 每日清理：删除缓存根下一级条目中超过 maxAgeDays 未更新的（文件或分享子目录） */
export async function pruneQuarkPlayCache(): Promise<{ removed: number; freedBytes: number }> {
  const limits = await getQuarkPlayLimits()
  const cacheDirFid = await ensureCacheDir()
  const roots = (await listOwnDir(cacheDirFid)) as CacheEntryLite[]
  const cutoff = Date.now() - limits.maxAgeDays * 24 * 60 * 60 * 1000
  let removed = 0
  let freedBytes = 0
  for (const e of roots) {
    if (Number(e.updated_at || Date.now()) >= cutoff) continue
    let freed = Number(e.size || 0)
    if (e.dir) {
      const children = (await listOwnDir(String(e.fid))) as CacheEntryLite[]
      freed = children.reduce((sum, c) => sum + (c.dir ? 0 : Number(c.size || 0)), 0)
    }
    try {
      await deleteOwnEntry(String(e.fid))
      removed += e.dir ? Math.max(1, (e as any).file_count ?? 1) : 1
      freedBytes += freed
    } catch (err) {
      logError(`[QuarkPlay] 过期缓存清理失败 ${String(e.file_name)}: ${(err as Error).message}`)
    }
  }
  return { removed, freedBytes }
}

/** 缓存目录 fid（cron_config 持久化；网盘里被手动删除则自动重建） */
async function ensureCacheDir(): Promise<string> {
  const repo = new CronConfigRepository()
  const saved = await repo.getJson<{ fid?: string }>(CACHE_DIR_KEY, {})
  if (saved.fid) {
    const q = new URLSearchParams({ pr: 'ucpro', fr: 'pc', pdir_fid: saved.fid, _page: '1', _size: '1', _fetch_total: '1' })
    const check = await quarkApi(`${QUARK_API_PC}/file/sort?${q}`, { method: 'GET' })
    if (check?.code === 0) return saved.fid
  }
  const created = await quarkApi(`${QUARK_API_PC}/file?${QUARK_COMMON_QS}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ pdir_fid: '0', file_name: CACHE_DIR_NAME, dir_path: '', dir_init_lock: false }),
  })
  let fid = created?.data?.fid ? String(created.data.fid) : ''
  if (!fid) {
    // 同名冲突（目录已存在但 cron_config 丢失映射）→ 按名列根目录回查
    if (!/同名冲突|doloading/i.test(String(created?.message))) {
      throw new BusinessError(`创建缓存目录失败: ${created?.message || `code ${created?.code}`}`)
    }
    const roots = await listOwnDir('0')
    const existing = roots.find((f) => f.file_name === CACHE_DIR_NAME)
    if (!existing?.fid) throw new BusinessError(`缓存目录同名冲突且回查失败: ${created?.message}`)
    fid = String(existing.fid)
  }
  await repo.setJson(CACHE_DIR_KEY, { fid }, '夸克在线播放临时转存目录（QuarkPlayService）')
  return fid
}

/** 取/建缓存根下一级分享子目录（AI播放预览缓存/s_<shareId12>）：
 *  按分享隔离，避免不同剧集同名文件（01.mp4/第1集.mp4）互相命中播错内容。 */
async function ensureShareCacheDir(rootFid: string, shareId: string): Promise<string> {
  const name = `s_${shareId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 12)}`
  const roots = (await listOwnDir(rootFid)) as QuarkShareEntry[]
  const hit = roots.find((f) => f.dir && f.file_name === name)
  if (hit?.fid) return String(hit.fid)
  const created = await quarkApi(`${QUARK_API_PC}/file?${QUARK_COMMON_QS}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ pdir_fid: rootFid, file_name: name, dir_path: '', dir_init_lock: false })
  })
  if (created?.data?.fid) return String(created.data.fid)
  const again = (await listOwnDir(rootFid)) as QuarkShareEntry[]
  const found = again.find((f) => f.dir && f.file_name === name)
  if (!found?.fid) throw new BusinessError(`创建分享缓存目录失败: ${created?.message || `code ${created?.code}`}`)
  return String(found.fid)
}

/** 列自己网盘目录（分页拉全；找同名缓存文件用） */
async function listOwnDir(dirFid: string): Promise<QuarkShareEntry[]> {
  const all: QuarkShareEntry[] = []
  for (let page = 1; page <= 20; page += 1) {
    const q = new URLSearchParams({ pr: 'ucpro', fr: 'pc', pdir_fid: dirFid, _page: String(page), _size: '100', _fetch_total: '1', _sort: 'updated_at:desc' })
    const json = await quarkApi(`${QUARK_API_PC}/file/sort?${q}`, { method: 'GET' })
    if (json?.code !== 0) throw new BusinessError(`列网盘目录失败: ${json?.message || `code ${json?.code}`}`)
    const list = (json?.data?.list || []) as QuarkShareEntry[]
    all.push(...list)
    if (list.length === 0 || all.length >= Number(json?.data?.metadata?._total ?? 0)) break
  }
  return all
}

/** 转存分享文件到自己网盘目录，返回新 fid（重复转存被去重时按文件名回查） */
async function saveToDrive(pwdId: string, stoken: string, entry: QuarkShareEntry, toDirFid: string): Promise<string> {
  const save = await quarkApi(`${QUARK_API_PC}/share/sharepage/save?${QUARK_COMMON_QS}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      fid_list: [entry.fid], fid_token_list: [entry.share_fid_token], to_pdir_fid: toDirFid,
      pwd_id: pwdId, stoken, pdir_fid: '0', scene: 'link',
    }),
  })
  if (save?.code !== 0) throw new BusinessError(`夸克转存失败: ${save?.message || `code ${save?.code}`}`)
  const taskId = String(save?.data?.task_id || '')
  // 同步完成时结果直出 task_resp；异步任务轮询至 status=2（夸克两种形态都实测出现过）
  const taskData = save?.data?.task_resp?.data ?? {}
  let savedFid = ((taskData.save_result?.save_as_top_fids) || [])[0]
  if (!savedFid && taskId) {
    for (let retry = 0; retry < 10 && !savedFid; retry += 1) {
      await new Promise((r) => setTimeout(r, SAVE_TASK_FIRST_DELAY_MS))
      const tq = new URLSearchParams({ pr: 'ucpro', fr: 'pc', task_id: taskId, retry_index: String(retry) })
      const tr = await quarkApi(`${QUARK_API_PC}/task?${tq}`, { method: 'GET' })
      const td = tr?.data ?? {}
      if (td.status === 2) savedFid = ((td.save_result?.save_as_top_fids) || [])[0]
    }
  }
  if (savedFid) return String(savedFid)
  // 兜底回查：按文件名找目标目录（轮询响应有时不带 save_result）
  const found = (await listOwnDir(toDirFid)).find((f) => f.file_name === entry.file_name)
  if (!found?.fid) throw new BusinessError('转存已完成但未能定位新文件 fid')
  return String(found.fid)
}

/** 取自己网盘文件的原画下载直链（video/mp4，Range 206 支持拖动）。
 *  刚转存的文件元数据有就绪窗口（实测秒传后立即调用报 download file size limit，
 *  数秒后同 fid 成功）——对该错误短暂重试。 */
async function fetchDownloadUrl(fid: string): Promise<string> {
  let lastMsg = ''
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, SAVE_TASK_RETRY_MS))
    const json = await quarkApi(QUARK_API_DOWNLOAD, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ fids: [fid] }),
    })
    if (json?.code === 0) {
      const url = String((json?.data?.[0]?.download_url) || '')
      if (url) return url
    }
    lastMsg = json?.message || `code ${json?.code}`
  }
  throw new BusinessError(`夸克取下载直链失败: ${lastMsg}`)
}

/** 在树中按 fid 找节点（本地 JSON 解析，零请求） */
function findNodeByFid(root: FileTreeNode, fid: string): FileTreeNode | null {
  const walk = (node: FileTreeNode): FileTreeNode | null => {
    if (node.fid === fid) return node
    for (const child of node.children ?? []) {
      const hit = walk(child)
      if (hit) return hit
    }
    return null
  }
  return walk(root)
}

/**
 * 沿文件树祖先链逐层列分享目录，定位 fid 对应的分享 entry（含转存必需的 share_fid_token）。
 * 根层文件（祖先链为空）在 pdir_fid='0' 那一层命中。
 */
async function locateShareEntry(share: Share, pwdId: string, stoken: string, fid: string): Promise<QuarkShareEntry> {
  const chain = findAncestorFidChain(share.fileTree!.tree!, fid)
  if (!chain) throw new BusinessError('文件树中找不到该文件（fid 不匹配），请先刷新文件树')
  let entries = await listDirAll(pwdId, stoken, '0', (e) => e.fid === fid || chain.includes(e.fid))
  for (const dirFid of chain) {
    const entry = entries.find((e) => e.fid === dirFid)
    if (!entry) throw new BusinessError('目录定位失败：分享内容与文件树不一致，请先刷新文件树')
    if (entry.fid === fid) break
    entries = await listDirAll(pwdId, stoken, dirFid, (e) => e.fid === fid)
  }
  const target = entries.find((e) => e.fid === fid)
  if (!target) throw new BusinessError('文件定位失败：分享内容与文件树不一致，请先刷新文件树')
  if (!target.share_fid_token) throw new BusinessError('列表未返回该文件的 share_fid_token，无法转存')
  return target
}

/**
 * 定位分享文件并确保已转存到缓存目录，返回 { ownFid, target }。
 * 缓存命中短路：文件名从树 JSON 本地解析，同名已转存时只花「列目录」一次请求，
 * 跳过 token/逐层定位/转存三大耗时步骤（二次点播 1~2s 返回 vs 全链路 10~20s）。
 */
async function resolveOwnFile(share: Share, fid: string): Promise<{ ownFid: string; target: QuarkShareEntry }> {
  if (!share.fileTree?.tree) throw new BusinessError('该资源尚无文件树，请先刷新文件树')
  const node = findNodeByFid(share.fileTree.tree, fid)
  if (!node) throw new BusinessError('文件树中找不到该文件（fid 不匹配），请先刷新文件树')
  if (node.type !== 'file' || !VIDEO_EXT.test(String(node.name || ''))) {
    throw new BusinessError('仅视频文件支持在线播放')
  }

  const rootFid = await ensureCacheDir()
  const shareDirFid = await ensureShareCacheDir(rootFid, share.id)
  const cached = (await listOwnDir(shareDirFid)).find((f) => f.file_name === node.name)
  if (cached?.fid) {
    return { ownFid: String(cached.fid), target: { fid, file_name: node.name, duration: null } }
  }

  // 未命中：先过限额闸门（单文件上限 / 网盘余量 / 缓存总量），再走 token→定位→转存
  const limits = await getQuarkPlayLimits()
  const needBytes = Number(node.size || 0)
  if (needBytes > 0 && needBytes > limits.maxFileBytes) {
    throw new BusinessError(
      `该文件 ${fmtGB(needBytes)} 超过公开播单单文件上限 ${fmtGB(limits.maxFileBytes)}，请转存后观看`
    )
  }
  await assertDriveCapacity(needBytes, limits)
  await evictCacheIfNeeded(rootFid, needBytes, limits, shareDirFid)

  const pwdId = (share.url || '').match(/\/s\/([a-zA-Z0-9_-]{6,})/)?.[1]
  if (!pwdId) throw new BusinessError('夸克链接无法解析 pwd_id')
  const stoken = await fetchStoken(pwdId, (share.extractCode || '').trim())
  const target = await locateShareEntry(share, pwdId, stoken, fid)
  const ownFid = await saveToDrive(pwdId, stoken, target, shareDirFid)
  return { ownFid, target }
}

/**
 * 取夸克分享内指定文件的在线播放地址（转存直链方案；url 为后端流代理端点，
 * 后端带配置 cookie 从夸克 CDN 拉流转发——浏览器跨站直连会因 SameSite cookie
 * 不携带被 checkplay 拒（auth not found），代理是唯一稳定通路）
 * @param shareId 资源 id
 * @param fid 文件树节点 fid（树缓存定位用）
 */
export async function getQuarkPlayUrl(shareId: string, fid: string): Promise<QuarkPlayUrl> {
  try {
    const share = await new ShareRepository().findOneWhere({ id: shareId })
    if (!share) throw new BusinessError('资源不存在')
    if (share.platform !== 'QUARK') throw new BusinessError('仅夸克资源支持在线播放')
    const status = Number((share as any).status)
    if (status !== SHARE_STATUS.ONLINE) throw new BusinessError('资源已下架或已删除，暂不支持播放')

    // 双路下发：url = 夸克 CDN 原画直链（浏览器登录夸克时自动携带凭据直连，
    // video 需 referrerpolicy=no-referrer——CDN 校验 Referer）；proxyUrl = 流代理降级
    const { target, ownFid } = await resolveOwnFile(share, fid)
    const st = issueStreamTicket(shareId, fid)

    return {
      directUrl: await fetchDownloadUrl(ownFid),
      proxyUrl: `/api/share/file-tree/play-stream/${shareId}?fid=${encodeURIComponent(fid)}&st=${st}`,
      name: target.file_name,
      duration: typeof target.duration === 'number' && target.duration > 0 ? target.duration : null,
      resolution: '原画',
    }
  } finally {
    // 请求结束：进程内轮换态丢弃（配置 cookie 保持用户粘贴的原样，不回写）
    liveCookie = ''
  }
}

/** 直链缓存：夸克直链签名有效期 3 小时（auth_key=...-10800-...），缓存 2.5 小时——
 *  video 拖动的多次请求在缓存内秒回，不重复走定位/转存/签发全链路 */
const directUrlCache = new Map<string, { url: string; exp: number }>()
const DIRECT_URL_MS = 150 * 60 * 1000

/** 取某分享文件的夸克 CDN 原画直链（缓存内直接复用；流代理端点的核心供给）。
 *  自愈：网盘侧转存文件被清理（用户删/夸克回收）会导致 download 404——失效缓存、
 *  重新转存并重签一次（resolveOwnFile 的目录同名查不到即重新转存）。 */
export async function ensureFreshDirectUrl(shareId: string, fid: string): Promise<string> {
  const cacheKey = `${shareId}:${fid}`
  const cached = directUrlCache.get(cacheKey)
  if (cached && cached.exp > Date.now()) return cached.url

  let lastErr: Error | null = null
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (attempt > 0) directUrlCache.delete(cacheKey)
    try {
      const share = await new ShareRepository().findOneWhere({ id: shareId })
      if (!share) throw new BusinessError('资源不存在')
      const { ownFid } = await resolveOwnFile(share, fid)
      const url = await fetchDownloadUrl(ownFid)
      directUrlCache.set(cacheKey, { url, exp: Date.now() + DIRECT_URL_MS })
      return url
    } catch (e) {
      lastErr = e as Error
    }
  }
  throw lastErr ?? new BusinessError('取直链失败')
}

export interface QuarkWarmPairResult {
  shareId: string
  fid: string
  ok: boolean
  message?: string
}

/** 直链批量预热（quarkDirectUrlWarm 定时任务保温用）：逐条刷新 directUrlCache（2.5h 有效），
 *  单条失败不中断（逐条结果回传，同 saveQuarkShareFiles 批量语义）；结束回写 cookie 轮换态。 */
export async function warmDirectUrls(pairs: { shareId: string; fid: string }[]): Promise<QuarkWarmPairResult[]> {
  const results: QuarkWarmPairResult[] = []
  try {
    for (const pair of pairs) {
      try {
        await ensureFreshDirectUrl(pair.shareId, pair.fid)
        results.push({ shareId: pair.shareId, fid: pair.fid, ok: true })
      } catch (e) {
        results.push({ shareId: pair.shareId, fid: pair.fid, ok: false, message: (e as Error).message })
      }
    }
  } finally {
    void flushCookie()
    liveCookie = ''
  }
  return results
}

/** 播放流转发：后端带配置 cookie 从夸克 CDN 拉流（Range 透传），供 Controller pipe 给浏览器。
 *  浏览器直连 CDN 会因 SameSite cookie 不跨站携带被 checkplay 拒（auth not found 403）——
 *  代理是夸克会话安全模型下第三方站点的唯一稳定通路。
 *  拉流 403/404（直链过期或网盘侧转存文件被清理）→ 失效缓存重签一次。 */
export async function openPlayStream(shareId: string, fid: string, rangeHeader: string | undefined): Promise<Response> {
  const fetchUpstream = async (): Promise<Response> => {
    const directUrl = await ensureFreshDirectUrl(shareId, fid)
    const headers: Record<string, string> = {
      'user-agent': QUARK_CLIENT_UA,
      cookie: await loadCookie(),
      referer: QUARK_REFERER,
    }
    if (rangeHeader) headers.range = rangeHeader
    return fetch(directUrl, { headers, redirect: 'follow', signal: AbortSignal.timeout(DIRECT_URL_FETCH_TIMEOUT_MS) })
  }
  let upstream = await fetchUpstream()
  if (upstream.status === 403 || upstream.status === 404) {
    directUrlCache.delete(`${shareId}:${fid}`)
    upstream = await fetchUpstream()
  }
  void flushCookie()
  return upstream
}

/** 读取播放 cookie 配置（设置页用；未配置时 cookie 为空串） */
export async function getQuarkPlayCookieConfig(): Promise<QuarkPlayCookieConfig & { updatedAt: Date | null }> {
  const repo = new CronConfigRepository()
  const config = await repo.getJson<QuarkPlayCookieConfig>(CONFIG_KEY, { cookie: '' })
  const row = await repo.findByKey(CONFIG_KEY)
  return { cookie: config.cookie || '', updatedAt: (row as any)?.updatedAt ?? null }
}

/** 保存播放 cookie 配置（设置页入口；全量替换。换新 cookie 时清空进程内轮换态） */
export async function saveQuarkPlayCookie(cookie: string): Promise<void> {
  const trimmed = cookie.trim()
  if (!trimmed) throw new BusinessError('cookie 不能为空')
  await new CronConfigRepository().setJson(CONFIG_KEY, { cookie: trimmed } satisfies QuarkPlayCookieConfig, '夸克在线播放登录 cookie（QuarkPlayService）')
  liveCookie = ''
}

/** cookie 脱敏预览（前 6 后 4；敏感凭据不回传全量） */
export function maskCookie(cookie: string): string {
  if (!cookie) return ''
  if (cookie.length <= 12) return '****'
  return `${cookie.slice(0, 6)}...${cookie.slice(-4)}（${cookie.length} 字符）`
}

// ==================== 管理端转存（2026-10-14 保存资源到指定夸克文件夹） ====================

export interface QuarkFolderItem {
  fid: string
  name: string
}

/** 列自己网盘指定目录下的文件夹（目标文件夹浏览器用；dirFid 缺省为根目录） */
export async function listMyQuarkFolders(dirFid = '0'): Promise<QuarkFolderItem[]> {
  try {
    const list = await listOwnDir(dirFid)
    return list.filter((f) => f.dir).map((f) => ({ fid: String(f.fid), name: f.file_name }))
  } finally {
    liveCookie = ''
  }
}

export interface QuarkSaveItemResult {
  /** 分享文件树节点 fid */
  fid: string
  name: string
  ok: boolean
  /** 转存成功后的新 fid（自己网盘内） */
  savedFid?: string
  message?: string
}

/**
 * 把夸克分享的资源（文件树节点，文件或整个文件夹）转存到自己网盘的指定目录。
 * 多选逐条转存、单条失败不中断（结果逐条回传）；token 只取一次。
 * 树缓存定位 fid → 新鲜 share_fid_token → saveToDrive，与播放链路同源。
 */
export async function saveQuarkShareFiles(shareId: string, fids: string[], toDirFid: string): Promise<QuarkSaveItemResult[]> {
  try {
    const share = await new ShareRepository().findOneWhere({ id: shareId })
    if (!share) throw new BusinessError('资源不存在')
    if (share.platform !== 'QUARK') throw new BusinessError('仅夸克资源支持转存')
    if (!share.fileTree?.tree) throw new BusinessError('该资源尚无文件树，请先刷新文件树')
    const pwdId = (share.url || '').match(/\/s\/([a-zA-Z0-9_-]{6,})/)?.[1]
    if (!pwdId) throw new BusinessError('夸克链接无法解析 pwd_id')
    const stoken = await fetchStoken(pwdId, (share.extractCode || '').trim())

    const results: QuarkSaveItemResult[] = []
    for (const fid of fids) {
      const node = findNodeByFid(share.fileTree.tree, fid)
      if (!node) {
        results.push({ fid, name: fid, ok: false, message: '文件树中找不到该节点（fid 不匹配）' })
        continue
      }
      try {
        const entry = await locateShareEntry(share, pwdId, stoken, fid)
        const savedFid = await saveToDrive(pwdId, stoken, entry, toDirFid)
        results.push({ fid, name: node.name, ok: true, savedFid })
      } catch (e) {
        results.push({ fid, name: node.name, ok: false, message: (e as Error).message })
      }
    }
    void flushCookie()
    return results
  } finally {
    liveCookie = ''
  }
}
