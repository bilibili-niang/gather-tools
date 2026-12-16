/**
 * 平台探测器契约：每个网盘一个模块，统一探测输入/输出。
 * 分发入口见 ./index.ts 的 probeShare()。
 */
import type { LinkStatus } from '@/config/shareEnums'
import type { FileTreeNode } from '@/schema/share/Share'

export interface ProbeShareOptions {
  /** 提取码（share 表 extractCode / URL pwd= 捕获值），无则 undefined */
  extractCode?: string | null
  /** 是否递归抓文件树（默认 true；false 则只拿标题+状态，最快） */
  fetchTree?: boolean
  /** 单链接探测总预算 ms（默认 8000，超时截断树并标 truncated） */
  budgetMs?: number
  /** 树递归深度上限（默认 4） */
  maxDepth?: number
  /** 树条目总数上限（默认 500，超出截断） */
  maxEntries?: number
  /** 目录内分页大小（默认 50） */
  pageSize?: number
  /** 同一分享内相邻请求间隔 ms（默认 400，防 429） */
  requestIntervalMs?: number
  /** 测试用 fetch 替身 */
  fetchImpl?: typeof fetch
}

export interface ProbeShareResult {
  /** 直接写 share.linkStatus */
  linkStatus: LinkStatus
  /** 判定依据（写 linkCheckReason 用） */
  reason: string
  /** 平台侧真实分享标题（夸克 share.title 等），尽力而为 */
  title: string | null
  /** 文件+目录总数（平台直出，树截断时以此为准） */
  fileCount: number | null
  /** 目录树根节点；fetchTree=false / 需提取码未提供 / 失败时为 null */
  tree: FileTreeNode | null
  /** 全部文件字节总和；树截断时 null（不可信） */
  totalSize: number | null
  /** 树是否因深度/条目/预算被截断 */
  truncated: boolean
  elapsedMs: number
  /** HTML 兜底探测附带：HTTP 状态 */
  httpStatus?: number | null
  /** HTML 兜底探测附带：重定向后的最终 URL（识别"302 跳首页/错误页"类失效） */
  finalUrl?: string | null
  /** HTML 兜底探测附带：HTML 长度 */
  htmlLength?: number
}

/** 平台探测器内部入参（探测主流程的规整视图） */
export interface ProberProbeOptions {
  extractCode: string | null
  fetchTree: boolean
  budgetMs: number
  maxDepth: number
  maxEntries: number
  pageSize: number
  requestIntervalMs: number
  fetchImpl?: typeof fetch
}

/** 单平台探测器探测结果（不含分发层补全） */
export type ProberProbeResult = ProbeShareResult

/**
 * 平台探测器：
 * - 返回 ProberProbeResult = 已有结论（VALID/INVALID/ERROR）
 * - 返回 null = 该平台放弃内容级判定（分发层回落 HTML 文案兜底）
 * - 抛错 = 网络层失败（含 429），分发层按 ERROR 处理，不可判 INVALID
 */
export interface PlatformProber {
  probe(url: string, opts: ProberProbeOptions): Promise<ProberProbeResult | null>
}
