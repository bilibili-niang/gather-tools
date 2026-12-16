/**
 * 阿里云盘探测器（API 级，端点/字段 2026-09-03 本机真实链接实测）
 *
 * 分享错误码语义（实测 + AList/OpenList 驱动源码）：
 * - ShareLink.Cancelled / NotFound.ShareLink 等失效类 → INVALID
 * - 带码分享未提供码 / 码错误 → token 接口报错，分享本身存在
 */

import { LINK_STATUS } from '@/config/shareEnums'
import type { FileTreeNode } from '@/schema/share/Share'
import { DESKTOP_UA, requestWithTimeout } from '@/utils/httpFetch'
import { sleep, sumFileSize, composeTreeRoot, type BaseProbeContext } from './shared'
import type { ProberProbeOptions, ProberProbeResult } from './types'

const ALIYUN_BASE = 'https://api.alipan.com'
const ALIYUN_HEADERS = {
  'content-type': 'application/json',
  'user-agent': DESKTOP_UA,
  origin: 'https://www.alipan.com',
  referer: 'https://www.alipan.com/',
  'x-canary': 'client=web,app=share,version=v2.3.1',
}

function aliyunIsInvalidCode(code: string): boolean {
  // NotFound.ShareLink（分享不存在）/ ShareLink.Cancelled（已取消）实测均属失效；
  // ShareLink.ContentInvalid（分享内容无效，资源被清理/屏蔽）同为确定性失效——
  // 若归 ERROR，treeRefresh 队列不写哨兵、该行永久占队头并堵死 stale 重探
  // （2026-10-12 生产实测 37 条阿里死链每 2 小时重探一轮、noTreeRemaining 恒 37）
  // 2026-12-09 补充 punished（ShareLinkPunished.PdsShareCloseFiletype 实测：平台封禁
  // 该类文件分享，重试永无结果，必须归失效才写哨兵出队）
  return /cancel|not\s*found|not.*exist|invalid.*share|share.*invalid|content\s*invalid|expired|forbid|deleted|punish/i.test(code)
}
/** 提取码类错误码（实测两处来源）：token 接口 password 类 / 分享信息接口 InvalidResource.SharePwd */
function aliyunIsPwdCode(code: string): boolean {
  return /password|share_?pwd/i.test(code)
}

/** 阿里 POST JSON 请求；非 2xx 时尝试解析 body code（阿里错误也走 HTTP 400 + JSON body）。
 * 429 频控退避重试一次（批量检测场景实测 300ms 间隔即触发 IP 限频） */
async function aliyunFetch(path: string, body: Record<string, any>, extraHeaders: Record<string, string> = {}, ctx: BaseProbeContext): Promise<any> {
  const remaining = ctx.deadline - Date.now()
  if (remaining < 1500) throw new Error('探测预算耗尽')
  let res = await requestWithTimeout(
    `${ALIYUN_BASE}${path}`,
    {
      method: 'POST',
      headers: { ...ALIYUN_HEADERS, ...extraHeaders },
      body: JSON.stringify(body)
    },
    Math.min(8000, remaining),
    ctx.fetchFn
  )
  if (res.status === 429) {
    // 退避后重试一次；仍 429 抛错归 ERROR（绝不据此判 INVALID）
    await sleep(3000)
    const retryRemaining = ctx.deadline - Date.now()
    if (retryRemaining < 1500) throw new Error('阿里接口 HTTP 429 频控')
    res = await requestWithTimeout(
      `${ALIYUN_BASE}${path}`,
      {
        method: 'POST',
        headers: { ...ALIYUN_HEADERS, ...extraHeaders },
        body: JSON.stringify(body)
      },
      Math.min(8000, retryRemaining),
      ctx.fetchFn
    )
    if (res.status === 429) throw new Error('阿里接口 HTTP 429 频控')
  }
  const json = await res.json().catch(() => null)
  if (!res.ok && !json) throw new Error(`阿里接口 HTTP ${res.status}`)
  return json ?? { __httpStatus: res.status }
}

/** 阿里递归列目录：marker 翻页 + folder 按 file_id 递归 */
async function aliyunListDir(shareToken: string, shareId: string, parentFileId: string, depth: number, ctx: BaseProbeContext): Promise<FileTreeNode[]> {
  const nodes: FileTreeNode[] = []
  let marker = ''
  for (;;) {
    await sleep(ctx.intervalMs)
    const json = await aliyunFetch('/adrive/v3/file/list', {
      share_id: shareId,
      parent_file_id: parentFileId,
      limit: Math.min(200, Math.max(20, ctx.pageSize * 2)),
      marker,
      order_by: 'name',
      order_direction: 'ASC',
    }, { 'x-share-token': shareToken }, ctx)
    if (json?.code) throw new Error(`阿里 list 错误: ${json.code} ${json.message || ''}`)
    const items: any[] = json?.items || []
    for (const it of items) {
      if (ctx.entryCount >= ctx.maxEntries) { ctx.truncated = true; return nodes }
      if (Date.now() > ctx.deadline - 1500) { ctx.truncated = true; return nodes }
      ctx.entryCount += 1
      const isDir = it.type === 'folder'
      const node: FileTreeNode = { name: String(it.name || ''), type: isDir ? 'dir' : 'file' }
      if (!isDir && typeof it.size === 'number') node.size = it.size
      if (isDir && depth < ctx.maxDepth) {
        node.children = await aliyunListDir(shareToken, shareId, String(it.file_id), depth + 1, ctx)
      } else if (isDir) {
        ctx.truncated = true
      }
      nodes.push(node)
    }
    marker = String(json?.next_marker || '')
    if (!marker) break
  }
  return nodes
}

export async function aliyunProbe(url: string, opts: ProberProbeOptions): Promise<ProberProbeResult> {
  const startedAt = Date.now()
  const fail = (linkStatus: ProberProbeResult['linkStatus'], reason: string): ProberProbeResult => ({
    linkStatus, reason, title: null, fileCount: null, tree: null, totalSize: null, truncated: false, elapsedMs: Date.now() - startedAt,
  })
  // URL 尾部可能带全角句号等编码尾巴（extractPanLinks 历史遗留），decode 后再取 share_id
  let decodedUrl = url
  try { decodedUrl = decodeURIComponent(url) } catch { /* 保留原样 */ }
  const shareId = decodedUrl.match(/\/s\/([a-zA-Z0-9]+)/)?.[1]
  if (!shareId) {
    // 2026-12-09：/t/ 是阿里「快传」链接（页面 title 实测「阿里云盘快传」），不是分享页，
    // 无 share 语义、无目录可列，任何重试都建不了树 → 判失效出队（此前归 ERROR 永久堵队头）
    if (/\/t\/[A-Za-z0-9]+/.test(decodedUrl)) {
      return fail(LINK_STATUS.INVALID, '阿里快传链接（/t/ 非分享形态，不可建树）')
    }
    return fail(LINK_STATUS.ERROR, '阿里链接无法解析 share_id')
  }

  const ctx: BaseProbeContext = {
    fetchFn: opts.fetchImpl || fetch,
    deadline: startedAt + opts.budgetMs,
    intervalMs: opts.requestIntervalMs,
    pageSize: opts.pageSize,
    maxDepth: opts.maxDepth,
    maxEntries: opts.maxEntries,
    entryCount: 0,
    truncated: false,
  }

  // ① 匿名分享信息（失效判定 + title/file_count 直出）
  const info = await aliyunFetch('/adrive/v2/share_link/get_share_by_anonymous', { share_id: shareId }, {}, ctx)
  if (info?.code) {
    const code = String(info.code)
    const message = String(info.message || code)
    // 2026-12-09：InvalidResource.SharePwd 属于「码校验不通过」而非失效——分享本体还在，
    // 描述的是我们送去的 share_pwd 不对。此前一律归 ERROR（不写哨兵）导致这 9 条在
    // noTree 队列里每批重探、永不出队
    if (aliyunIsPwdCode(code)) {
      if (opts.extractCode) {
        return fail(LINK_STATUS.INVALID, '阿里接口: 提取码错误（InvalidResource.SharePwd）')
      }
      return fail(LINK_STATUS.VALID, '分享存在（需提取码，未提供）')
    }
    if (aliyunIsInvalidCode(code)) {
      return fail(LINK_STATUS.INVALID, `阿里接口: ${message}`)
    }
    // 未知错误码 → ERROR（不误杀）
    return fail(LINK_STATUS.ERROR, `阿里接口: ${code} ${message}`.slice(0, 120))
  }
  const shareTitle = info?.share_title || info?.share_name || null
  const fileCount = info?.file_count !== undefined && info?.file_count !== null ? Number(info.file_count) : null
  const hasPwd = info?.has_pwd === true

  const baseResult = (tree: FileTreeNode | null, totalSize: number | null): ProberProbeResult => ({
    linkStatus: LINK_STATUS.VALID,
    reason: '阿里接口分享存在',
    title: shareTitle ? String(shareTitle) : null,
    fileCount,
    tree,
    totalSize,
    truncated: ctx.truncated,
    elapsedMs: Date.now() - startedAt,
  })

  // 带码分享但未提供提取码 → 分享存在（对齐夸克 41008 语义），title 可判无树
  if (hasPwd && !opts.extractCode) {
    return {
      ...baseResult(null, null),
      reason: `分享存在（需提取码，未提供${shareTitle ? '，标题可判' : ''}）`,
    }
  }

  // ② share_token：仅当平台确认「分享带码」时才送 share_pwd
  // 2026-12-09 根因修复：此前只要库里有 extractCode 就送码，聚合页串码的脏码会让
  // 无码分享直接报 InvalidResource.SharePwd（实测 9 条：URL 尾巴混进别站提取码）
  const tokenBody: Record<string, any> = { share_id: shareId }
  if (hasPwd && opts.extractCode) tokenBody.share_pwd = opts.extractCode
  const token = await aliyunFetch('/v2/share_link/get_share_token', tokenBody, {}, ctx)
  if (token?.code) {
    if (aliyunIsPwdCode(token.code) && opts.extractCode) {
      return { linkStatus: LINK_STATUS.INVALID, reason: '阿里接口: 提取码错误', title: shareTitle ? String(shareTitle) : null, fileCount, tree: null, totalSize: null, truncated: false, elapsedMs: Date.now() - startedAt }
    }
    // 其他 token 错误（网络/风控类）→ ERROR
    return { linkStatus: LINK_STATUS.ERROR, reason: `阿里接口: ${token.code} ${token.message || ''}`.slice(0, 120), title: shareTitle ? String(shareTitle) : null, fileCount, tree: null, totalSize: null, truncated: false, elapsedMs: Date.now() - startedAt }
  }
  const shareToken: string = token?.share_token || ''
  if (!shareToken) {
    return { linkStatus: LINK_STATUS.ERROR, reason: '阿里接口返回无 share_token', title: shareTitle ? String(shareTitle) : null, fileCount, tree: null, totalSize: null, truncated: false, elapsedMs: Date.now() - startedAt }
  }

  if (!opts.fetchTree) return baseResult(null, null)

  // ③ 递归建树（根层唯一文件直接作树根，不包合成目录壳）
  let children = await aliyunListDir(shareToken, shareId, 'root', 0, ctx)

  // 2026-12-09 兜底：个别分享的平台元数据在 info.file_infos 里给了根条目（file_id/type），
  // 但 /file/list 对 'root' 返回空（单文件/特殊根形态）。此时用 file_infos 作根递归，
  // 不再直接判「无树」——此前这一形态被当成空分享白白丢掉
  if (children.length === 0) {
    const infos: any[] = Array.isArray((info as any)?.file_infos) ? (info as any).file_infos : []
    if (infos.length > 0) {
      for (const it of infos) {
        if (ctx.entryCount >= ctx.maxEntries) { ctx.truncated = true; break }
        const isDir = it?.type === 'folder'
        ctx.entryCount += 1
        const node: FileTreeNode = { name: String(it?.file_name || it?.name || ''), type: isDir ? 'dir' : 'file' }
        if (isDir && ctx.maxDepth > 0) {
          node.children = await aliyunListDir(shareToken, shareId, String(it?.file_id || 'root'), 1, ctx)
        }
        children.push(node)
      }
    }
  }

  // 平台侧空分享（2026-12-09 实测确证，非我方参数问题）：
  // info 里 file_count 仍写着 1，但 file_infos 为空且 root 列表稳定返回空 items，
  // 浏览器直接打开 https://www.alipan.com/s/xxx 页面同样显示「该文件夹下没有分享的文件」。
  // 即分享者已把内容移空/平台屏蔽，任何参数都取不到内容 → 判 INVALID（分享存在但无内容，
  // 对资源站等价死链）。此前归 VALID 无树，既过不了 C 端建树门槛，又让 925 条永久占
  // noTree 队列（每 30 天哨兵过期重探一次、永远救不回来）。
  if (children.length === 0) {
    if (fileCount !== null && fileCount <= 0) {
      return {
        ...baseResult(null, null),
        linkStatus: LINK_STATUS.INVALID,
        reason: '阿里接口分享存在但内容为空（空目录分享，未建树）',
      }
    }
    return {
      ...baseResult(null, null),
      linkStatus: LINK_STATUS.INVALID,
      reason: '阿里接口分享存在但内容为空（分享者已移空/平台屏蔽，平台分享页同样显示无文件）',
    }
  }

  const tree: FileTreeNode = composeTreeRoot(children, String(shareTitle || ''))
  return {
    ...baseResult(tree, ctx.truncated ? null : sumFileSize(children)),
    fileCount: fileCount ?? ctx.entryCount,
  }
}
