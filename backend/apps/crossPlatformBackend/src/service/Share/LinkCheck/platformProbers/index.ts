/**
 * 平台探测器注册表 + 统一分发入口
 *
 * 结构（2026-09-06 重构，原 panShareProber.ts / panLinkChecker.ts 的平台逻辑拆到这里）：
 * - 每个网盘一个独立模块（API 级探测），error 语义按平台差异各自维护：
 *   - quarkProber   夸克：token/detail API，status=3 违规删除判 INVALID（修误判 VALID）
 *   - aliyunProber  阿里：anonymous + token + 递归列目录
 *   - baiduProber   百度：verify(randsk) + 分享页 HTML title
 * - 无 API 级探测的平台回落 htmlFallbackProbe（SSR 失效/有效文案匹配；
 *   纯前端渲染平台零信号时如实 ERROR，绝不猜 VALID）
 *
 * 返回语义：
 * - ProberProbeResult = 已有结论（含 HTML 兜底结论，永不 null）
 * - 抛错 = 网络层失败（含 429），由本层 catch 归 ERROR，不可判 INVALID
 */

import { LINK_STATUS, detectPlatform } from '@/config/shareEnums'
import { detailOnlyLogger } from '@/config/log4j'
import type { ProbeShareOptions, ProbeShareResult, PlatformProber } from './types'
import { quarkProbe, QuarkRateLimitError } from './quarkProber'
import { aliyunProbe } from './aliyunProber'
import { baiduProbe } from './baiduProber'
import { magnetProbe } from './magnetProber'
import { htmlFallbackProbe } from './htmlFallback'
import { PROBE_MAX_DEPTH, PROBE_MAX_ENTRIES, PROBE_BUDGET_MS, PROBE_PAGE_SIZE, PROBE_REQUEST_INTERVAL_MS } from './probeLimits'

export type { ProbeShareOptions, ProbeShareResult } from './types'

/** 平台专属探测器：有 API 级实现的平台在此注册；未注册平台走 HTML 兜底 */
const PLATFORM_PROBERS: Partial<Record<string, PlatformProber>> = {
  QUARK: { probe: quarkProbe },
  ALIYUN: { probe: aliyunProbe },
  BAIDU: { probe: baiduProbe },
  // 磁力/电驴：纯格式校验零网络（无分享页可探，0925 用户需求 P1-5）
  MAGNET: { probe: magnetProbe },
}

/**
 * 内容级探测统一入口（夸克/阿里/百度 API 级 + 其余平台 HTML 兜底）。
 * 返回结论永不 null；网络异常按 ERROR 处理。
 */
export async function probeShare(url: string, options: ProbeShareOptions = {}): Promise<ProbeShareResult> {
  // 三平台统一约束常量（probeLimits.ts，2026-09-08 收敛：深度 100 递归到底，兜底 maxEntries + budgetMs）
  const opts = {
    extractCode: options.extractCode ?? null,
    fetchTree: options.fetchTree ?? true,
    budgetMs: options.budgetMs ?? PROBE_BUDGET_MS,
    maxDepth: options.maxDepth ?? PROBE_MAX_DEPTH,
    maxEntries: options.maxEntries ?? PROBE_MAX_ENTRIES,
    pageSize: options.pageSize ?? PROBE_PAGE_SIZE,
    requestIntervalMs: options.requestIntervalMs ?? PROBE_REQUEST_INTERVAL_MS,
    fetchImpl: options.fetchImpl,
  }

  const platform = detectPlatform(url)
  const prober = PLATFORM_PROBERS[platform]
  if (prober) {
    try {
      return await prober.probe(url, opts)
    } catch (err: any) {
      if (err instanceof QuarkRateLimitError) {
        return { linkStatus: LINK_STATUS.ERROR, reason: err.message, title: null, fileCount: null, tree: null, totalSize: null, truncated: false, elapsedMs: 0 }
      }
      detailOnlyLogger.trace(`[platformProbers] ${platform} 探测异常: ${url} -> ${err?.message || err}`)
      // API 级探测网络异常：不猜 INVALID，直接 ERROR
      return {
        linkStatus: LINK_STATUS.ERROR,
        reason: `${platform} 探测异常: ${err?.message || err}`.slice(0, 160),
        title: null, fileCount: null, tree: null, totalSize: null, truncated: false,
        elapsedMs: 0,
      }
    }
  }

  // 无 API 探测器的平台：SSR HTML 文案兜底（内部自带网络异常 → ERROR）
  return htmlFallbackProbe(url, platform, opts)
}
