/**
 * fileTreeColumn - 探测结果 → share.fileTree 列存储结构的公共构造
 *
 * 2026-09-12 从 ShareLinkCheckService 抽出：链接检测（顺带刷树）与
 * 「更新文件树」操作（ShareFileTreeService）共用同一落库格式，避免两处漂移。
 * 探测不到树（result.tree 为 null）返回 null，由调用方决定保留原值。
 */
import type { FileTreeColumn } from '@/schema/share/Share'
import type { ProbeShareResult } from './platformProbers'
import type { LinkCheckResult } from './panLinkChecker'

export function buildFileTreeColumn(result: ProbeShareResult | LinkCheckResult): FileTreeColumn | null {
  if (!result.tree) return null
  return {
    version: 1,
    tree: result.tree,
    fileCount: result.fileCount ?? null,
    totalSize: result.totalSize ?? null,
    probedAt: new Date().toISOString(),
    truncated: result.truncated ?? false
  }
}
