/**
 * MAGNET 探测器（磁力/电驴）：纯格式校验，零网络
 *
 * 背景（0925 用户需求梳理 P1-5）：磁力/电驴链接没有网盘分享页可探，
 * 此前 link-check 无 MAGNET 探测器——1587 条链接永远「待检测」。
 *
 * 判定原则（对齐注册表共同约定）：
 * - 格式解析是权威证据：合法 ed2k（4 段 file 结构 + 32 位十六进制哈希）/
 *   合法 magnet（xt=urn:btih: 40 位十六进制或 32 位 base32）→ VALID
 *   （语义 = 「格式合法可用」，与网盘「分享页可达」区分，reason 写明）
 * - 结构/哈希非法 → INVALID（确定性证据，非猜测）
 * - 本探测器不发起任何网络请求，永不 ERROR
 */

import { LINK_STATUS } from '@/config/shareEnums'
import type { ProberProbeOptions, ProberProbeResult } from './types'

/** ed2k 哈希段：32 位十六进制 */
const ED2K_HASH_RE = /^[0-9a-fA-F]{32}$/
/** BT info-hash：40 位十六进制（sha1）或 32 位 base32 */
const BT_HASH_RE = /^([0-9a-fA-F]{40}|[A-Za-z2-7]{32})$/

/** 从链接提取展示标题（ed2k 文件名 / magnet dn= 参数），尽力而为 */
function extractTitle(url: string): string | null {
  if (url.startsWith('ed2k://')) {
    const parts = url.split('|')
    if (parts.length >= 3 && parts[1] === 'file') {
      try { return decodeURIComponent(parts[2]).slice(0, 200) } catch { return parts[2].slice(0, 200) }
    }
    return null
  }
  const m = url.match(/[?&]dn=([^&]+)/)
  if (m) {
    try { return decodeURIComponent(m[1].replace(/\+/g, ' ')).slice(0, 200) } catch { return m[1].slice(0, 200) }
  }
  return null
}

/** ed2k 链接格式校验：ed2k://|file|<名>|<字节>|<32hex哈希>|/ */
function validateEd2k(url: string): { ok: boolean; reason: string } {
  const parts = url.split('|')
  if (!/^ed2k:\/\/\|file\|/i.test(url) || parts.length < 6) {
    return { ok: false, reason: 'ed2k 结构非法（应为 ed2k://|file|名|字节|哈希|/ 四段）' }
  }
  const size = Number(parts[3])
  if (!Number.isFinite(size) || size <= 0) {
    return { ok: false, reason: `ed2k 文件大小非法：${parts[3].slice(0, 40)}` }
  }
  if (!ED2K_HASH_RE.test(parts[4])) {
    return { ok: false, reason: 'ed2k 哈希非法（应为 32 位十六进制）' }
  }
  return { ok: true, reason: `ed2k 格式校验通过（${(size / 1024 ** 3).toFixed(2)} GB）` }
}

/** magnet 链接格式校验：必须有合法 xt=urn:btih:<info-hash> */
function validateMagnet(url: string): { ok: boolean; reason: string } {
  if (!/^magnet:\?/i.test(url)) {
    return { ok: false, reason: 'magnet 结构非法（应以 magnet:? 开头）' }
  }
  const xt = url.match(/[?&]xt=urn:btih:([^&]+)/i)
  if (!xt) {
    return { ok: false, reason: 'magnet 缺少 xt=urn:btih: 信息哈希' }
  }
  if (!BT_HASH_RE.test(xt[1])) {
    return { ok: false, reason: 'btih 哈希非法（应为 40 位十六进制或 32 位 base32）' }
  }
  return { ok: true, reason: 'magnet 格式校验通过（btih 合法）' }
}

export async function magnetProbe(url: string, _opts: ProberProbeOptions): Promise<ProberProbeResult> {
  const isEd2k = url.toLowerCase().startsWith('ed2k://')
  const verdict = isEd2k ? validateEd2k(url) : validateMagnet(url)
  return {
    linkStatus: verdict.ok ? LINK_STATUS.VALID : LINK_STATUS.INVALID,
    reason: verdict.reason,
    title: extractTitle(url),
    fileCount: null,
    tree: null,
    totalSize: null,
    truncated: false,
    elapsedMs: 0,
  }
}
