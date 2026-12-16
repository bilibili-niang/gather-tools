/**
 * 网盘分享链接有效性检测器（对外统一入口）
 *
 * 2026-09-06 重构：平台判定逻辑全部下沉至 platformProbers/
 * （夸克/阿里/百度 API 级探测器 + HTML 文案兜底，注册表分发）。
 * 本文件只负责类型映射：verifyPanLink 的调用方（ShareLinkCheckService、PanCrawlService）
 * 拿到的 LinkCheckResult 语义与历史一致。
 *
 * 判定原则（各平台探测器共同遵守）：
 * - INVALID 只在有平台权威证据时判（失效文案 / status=3 / 404 / 错误码）
 * - 风控、频控、网络异常一律 ERROR，绝不误杀
 * - 纯前端渲染平台（阿里 Web）SSR 零信号时如实 ERROR，需人工核验
 */

import { LINK_STATUS } from '@/config/shareEnums'
import { probeShare } from './panShareProber'

export interface VerifyPanLinkOptions {
  /** 提取码（share.extractCode / URL pwd= 捕获值）。夸克传码后可探需码分享的真实内容 */
  extractCode?: string | null
  /** 是否顺带抓文件树（夸克/阿里/百度支持；默认 false 最快路径） */
  fetchTree?: boolean
}

export interface LinkCheckResult {
  /** 客观探测结果，直接写入 share.linkStatus */
  linkStatus: number
  /** 判定依据原文，写入 share.linkCheckReason，排查误判用 */
  reason: string
  /** 抓到的分享标题（"实际内容"证据），尽力而为可能为 null */
  title: string | null
  httpStatus: number | null
  /** 重定向后的最终 URL（识别"302 跳首页/错误页"类失效） */
  finalUrl: string | null
  /** 抓取到的 HTML 长度（过小通常意味着纯前端渲染骨架或错误页） */
  htmlLength: number
  elapsedMs: number
  /** 文件树根节点（fetchTree=true 且平台支持时非空） */
  tree?: import('@/schema/share/Share').FileTreeNode | null
  /** 文件+目录总数（平台直出） */
  fileCount?: number | null
  /** 全部文件字节总和（树截断时 null） */
  totalSize?: number | null
  /** 树是否被深度/条目/预算截断 */
  truncated?: boolean
}

export async function verifyPanLink(url: string, options: VerifyPanLinkOptions = {}): Promise<LinkCheckResult> {
  try {
    const probed = await probeShare(url, { extractCode: options.extractCode, fetchTree: options.fetchTree ?? false })
    return {
      linkStatus: probed.linkStatus,
      reason: probed.reason,
      title: probed.title,
      httpStatus: probed.httpStatus ?? null,
      finalUrl: probed.finalUrl ?? null,
      htmlLength: probed.htmlLength ?? 0,
      elapsedMs: probed.elapsedMs,
      tree: probed.tree,
      fileCount: probed.fileCount,
      totalSize: probed.totalSize,
      truncated: probed.truncated,
    }
  } catch (err: any) {
    // probeShare 内部已把网络异常归 ERROR；此处兜底防止意外抛错穿透到调用方
    return {
      linkStatus: LINK_STATUS.ERROR,
      reason: `探测异常: ${err?.message || err}`.slice(0, 160),
      title: null,
      httpStatus: null,
      finalUrl: null,
      htmlLength: 0,
      elapsedMs: 0,
    }
  }
}
