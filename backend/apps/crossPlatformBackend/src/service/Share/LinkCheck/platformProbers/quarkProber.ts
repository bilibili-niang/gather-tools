/**
 * 夸克网盘探测器（API 级，token + sharepage/detail）
 *
 * 关键事实（2026-09-03 实测校准，2026-09-06 补充违规删除形态）：
 * - token 报 41008（需要提取码）时 data 仍返回 title/file_num → 分享存在，
 *   判 VALID 而非 INVALID（修 panLinkChecker 的误杀）
 * - 41007 = 提取码错误；好友取消/不存在/审核中 → INVALID
 * - detail 的 list 条目 dir===true 时其 fid 作下层 pdir_fid 递归
 * - 根可能是单文件夹包裹：list 空 && share.first_file.dir===true 时从 first_file.fid 进
 * - 分页 _page/_size，metadata._total 终止；_sort 固定目录排前保证遍历稳定
 * - 无 cookie 高频会 429，需请求间隔 + 退避
 *
 * ⚠️ 违规删除形态（2026-09-06 实测 e20d4635 / pwd_id=400e58b8cb56）：
 *   token 与 detail 接口全部返回成功（code=0 + stoken），但
 *   share.status=3、partial_violation=true、violation_cnt=7、根 list=[]、first_file 缺失，
 *   前端展示"分享已被删除"。因此 token/stoken 成功 ≠ 分享有效，
 *   必须 detail 后检查 share.status，否则把已删分享误判 VALID。
 */

import { LINK_STATUS } from '@/config/shareEnums'
import type { FileTreeNode } from '@/schema/share/Share'
import { DESKTOP_UA, requestWithTimeout } from '@/utils/httpFetch'
import { makeProbeResult, sleep, sumFileSize, countEntries, composeTreeRoot, type BaseProbeContext } from './shared'
import type { ProberProbeOptions, ProberProbeResult } from './types'

/** 夸克专属 429（分发层映射为 ERROR 而非 INVALID） */
export class QuarkRateLimitError extends Error {
  constructor() {
    super('夸克接口 HTTP 429 频控')
  }
}

interface QuarkProbeContext extends BaseProbeContext {
  pwdId: string
  stoken: string
}

async function quarkFetch(
  url: string,
  init: RequestInit,
  ctx: Pick<QuarkProbeContext, 'fetchFn' | 'deadline'>,
): Promise<any> {
  const remaining = ctx.deadline - Date.now()
  if (remaining < 1500) throw new Error('探测预算耗尽')
  const res = await requestWithTimeout(
    url,
    {
      ...init,
      headers: {
        'user-agent': DESKTOP_UA,
        'accept-language': 'zh-CN,zh;q=0.9',
        ...(init.headers as Record<string, string> | undefined),
      },
    },
    Math.min(8000, remaining),
    ctx.fetchFn
  )
  if (res.status === 429) throw new QuarkRateLimitError()
  if (!res.ok) {
    // 失效分享 token/detail 会直接回 HTTP 404（body 不一定是 JSON）：
    // 尽量解析出 code/message；404 一律构造"分享不存在"，其余状态抛错归 ERROR
    const body = await res.json().catch(() => null)
    if (body && typeof body === 'object' && body.code !== undefined) return body
    if (res.status === 404) return { code: 40404, message: '分享不存在（HTTP 404）' }
    throw new Error(`夸克接口 HTTP ${res.status}`)
  }
  return await res.json()
}

/**
 * 拉取指定目录一层的全部条目（含分页，maxPages 限快速路径翻页数）
 * 返回 { list: 原始条目数组（fid/file_name/dir/size...）， share: 首页响应附带的分享元信息 }（detail 带 _fetch_share=1 时 data.share 直出，无需单独请求）
 */
async function quarkListDir(pdirFid: string, depth: number, ctx: QuarkProbeContext, maxPages = 50): Promise<{ list: any[]; share: any }> {
  const all: any[] = []
  let share: any = null
  let page = 1
  // 分页终止：metadata._total 或空页（越界页返回 code=0 + 空 list，双保险）
  for (;;) {
    const params = new URLSearchParams()
    params.set('pr', 'ucpro')
    params.set('fr', 'pc')
    params.set('pwd_id', ctx.pwdId)
    params.set('stoken', ctx.stoken)
    params.set('pdir_fid', pdirFid)
    params.set('_page', String(page))
    params.set('_size', String(ctx.pageSize))
    params.set('_fetch_banner', '0')
    params.set('_fetch_share', '1')
    params.set('_fetch_total', '1')
    params.set('_sort', 'file_type:asc,file_name:asc')
    const json = await quarkFetch(`https://drive-pc.quark.cn/1/clouddrive/share/sharepage/detail?${params}`, { method: 'GET', headers: { referer: 'https://pan.quark.cn/' } }, ctx)
    if (json?.code !== 0) throw new Error(`夸克 detail 错误: ${json?.message || `code ${json?.code}`}`)
    if (!share) share = json?.data?.share || null
    const list: any[] = json?.data?.list || []
    const total = Number(json?.data?.metadata?._total ?? 0)
    all.push(...list)
    if (list.length === 0 || all.length >= total || page >= maxPages) break
    page += 1
    await sleep(ctx.intervalMs)
  }
  return { list: all, share }
}

/** 原始条目 → FileTreeNode，dir 递归展开（受深度/条目/预算约束） */
async function quarkBuildNode(list: any[], depth: number, ctx: QuarkProbeContext): Promise<FileTreeNode[]> {
  const nodes: FileTreeNode[] = []
  for (const item of list) {
    if (ctx.entryCount >= ctx.maxEntries) {
      ctx.truncated = true
      break
    }
    if (Date.now() > ctx.deadline - 1500) {
      ctx.truncated = true
      break
    }
    ctx.entryCount += 1
    const isDir = item.dir === true
    const node: FileTreeNode = { name: String(item.file_name || ''), type: isDir ? 'dir' : 'file' }
    if (!isDir && typeof item.size === 'number') node.size = item.size
    if (item.fid) node.fid = String(item.fid)
    if (isDir && depth < ctx.maxDepth) {
      await sleep(ctx.intervalMs)
      const sub = await quarkListDir(String(item.fid), depth + 1, ctx)
      node.children = await quarkBuildNode(sub.list, depth + 1, ctx)
    } else if (isDir) {
      ctx.truncated = true // 深度到顶未展开
    }
    nodes.push(node)
  }
  return nodes
}

export async function quarkProbe(url: string, opts: ProberProbeOptions): Promise<ProberProbeResult> {
  const startedAt = Date.now()
  const pwdId = url.match(/\/s\/([a-zA-Z0-9_-]{6,})/)?.[1]
  if (!pwdId) {
    return makeProbeResult(startedAt, LINK_STATUS.ERROR, '夸克链接无法解析 pwd_id')
  }
  const fetchImpl = opts.fetchImpl || fetch
  const passcode = (opts.extractCode || '').trim()
  const deadline = startedAt + opts.budgetMs

  // ① token（passcode 传提取码；缺失时 41008）
  const tokenJson: any = await quarkFetch(
    'https://drive-h.quark.cn/1/clouddrive/share/sharepage/token?pr=ucpro&fr=pc',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', referer: 'https://pan.quark.cn/' },
      body: JSON.stringify({ pwd_id: pwdId, passcode }),
    },
    { fetchFn: fetchImpl, deadline },
  )

  if (tokenJson?.code !== 0) {
    const code = Number(tokenJson?.code)
    const message = String(tokenJson?.message || '').trim()
    // 41008 缺提取码：data 仍带 title/file_num，分享存在 → VALID（修误杀）
    if (code === 41008) {
      const title = tokenJson?.data?.title || null
      const fileCount = tokenJson?.data?.file_num ?? null
      return makeProbeResult(startedAt, LINK_STATUS.VALID, `分享存在（需提取码，未提供${title ? '，标题可判' : ''}）`, {
        title: title ? String(title) : null,
        fileCount: fileCount !== null ? Number(fileCount) : null
      })
    }
    if (code === 41007) {
      return makeProbeResult(startedAt, LINK_STATUS.INVALID, '夸克接口: 提取码错误')
    }
    // 其余（好友已取消分享 / 分享不存在 / 41038 审核中等）→ INVALID
    return makeProbeResult(startedAt, LINK_STATUS.INVALID, `夸克接口: ${message || `错误码 ${code}`}`)
  }

  const stoken: string = tokenJson?.data?.stoken || ''
  if (!stoken) {
    return makeProbeResult(startedAt, LINK_STATUS.ERROR, '夸克接口返回 code=0 但缺 stoken', {
      title: tokenJson?.data?.title || null,
      fileCount: tokenJson?.data?.file_num ?? null
    })
  }

  const ctx: QuarkProbeContext = {
    pwdId,
    stoken,
    fetchFn: fetchImpl,
    deadline,
    intervalMs: opts.requestIntervalMs,
    pageSize: opts.pageSize,
    maxDepth: opts.maxDepth,
    maxEntries: opts.maxEntries,
    entryCount: 0,
    truncated: false,
  }

  // ② 根目录首层（detail 带 _fetch_share=1，share 元信息顺带拿）。
  //    fetchTree=false 时只翻 1 页（快速验活路径），status 判定不依赖全量列表。
  await sleep(ctx.intervalMs)
  let rootRes = await quarkListDir('0', 0, ctx, opts.fetchTree ? 50 : 1)
  let rootList = rootRes.list
  const shareMeta = rootRes.share

  // ③ 违规/删除判定（2026-09-06 实测：token 成功 ≠ 分享有效）。
  //    status=3 且违规标记 → 前端展示"分享已被删除"，判 INVALID。
  const status = Number(shareMeta?.status ?? 1)
  if (status !== 1 && (status === 3 || shareMeta?.partial_violation === true)) {
    const violation = shareMeta?.violation_cnt ? `，violation_cnt=${shareMeta.violation_cnt}` : ''
    return makeProbeResult(startedAt, LINK_STATUS.INVALID, `夸克分享已被删除/取消（status=${status}${violation}）`, {
      title: shareMeta?.title ? String(shareMeta.title) : null
    })
  }

  // 单文件夹包裹形态：根 list 空 && share.first_file 是目录 → 从 first_file.fid 进
  let rootNameFallback = ''
  if (rootList.length === 0) {
    const ff = shareMeta?.first_file
    if (ff?.dir === true && ff.fid) {
      rootNameFallback = String(ff.file_name || '')
      await sleep(ctx.intervalMs)
      rootRes = await quarkListDir(String(ff.fid), 0, ctx, opts.fetchTree ? 50 : 1)
      rootList = rootRes.list
    }
  }

  const shareTitle = shareMeta?.title ? String(shareMeta.title) : null
  const fileCount = shareMeta?.file_num !== undefined && shareMeta?.file_num !== null ? Number(shareMeta.file_num) : null

  const result = (): ProberProbeResult =>
    makeProbeResult(startedAt, LINK_STATUS.VALID, '夸克接口返回 stoken，分享存在', {
      title: shareTitle,
      fileCount,
      truncated: ctx.truncated
    })

  if (!opts.fetchTree) return result()

  // ④ 递归建树（根层唯一文件直接作树根，不包合成目录壳）
  ctx.entryCount = rootList.length // 根层先计数
  const children = await quarkBuildNode(rootList, 0, ctx)
  const tree: FileTreeNode = composeTreeRoot(children, shareTitle || rootNameFallback || '')
  const treeCount = countEntries(children)
  return {
    ...result(),
    tree,
    fileCount: fileCount ?? treeCount,
    totalSize: ctx.truncated ? null : sumFileSize(children),
  }
}
