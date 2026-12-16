/**
 * ed2k 链接 → fileTree 合成（2026-10-04，纯函数零网络）
 *
 * 背景：库内 1524 条 ed2k 电驴资源（MAGNET 平台）无法像网盘链接那样探测目录——
 * ed2k 走 eDonkey/Kad 网络（非 BT DHT），元数据需在线共享节点，2026 年对该类内容
 * 基本不可得（noTreeProbedAt 哨兵全量标记）。但 ed2k 规范**内嵌文件名与字节数**：
 *   ed2k://|file|<name>|<size>|<md4>|/   （可重复多文件段）
 * 单文件/多文件链接的「树」可直接从链接确定性合成——文件名与大小是链接自带的
 * 真实信息，非猜测。识别链路（AI 审查 evidence / TMDB 匹配）本就依赖此内嵌文件名。
 *
 * 输出与 buildFileTreeColumn 同形状（version/tree/fileCount/totalSize/probedAt/truncated）。
 */
import type { FileTreeColumn, FileTreeNode } from '@/schema/share/Share'

export interface Ed2kFileEntry {
  name: string
  size: number
}

/**
 * 解析 ed2k 链接内嵌文件段。返回 null = 非法/无有效文件段
 * （哈希须 32 位十六进制 MD4；大小须正数；名字剥路径分隔符防伪嵌套）
 */
export function parseEd2kFiles(url: string): Ed2kFileEntry[] | null {
  if (!/^ed2k:\/\//i.test(url)) return null
  const body = url.replace(/^ed2k:\/\/\|file\|/i, '').replace(/\|\/\s*$/, '')
  const entries: Ed2kFileEntry[] = []
  for (const seg of body.split('|/')) {
    const parts = seg.split('|')
    if (parts.length < 3) continue
    const [rawName, sizeStr, hash] = parts
    const size = Number(sizeStr)
    if (!rawName || !Number.isFinite(size) || size <= 0 || !/^[0-9A-Fa-f]{32}$/.test(hash)) continue
    let name = rawName
    try {
      if (/%[0-9A-Fa-f]{2}/.test(name)) name = decodeURIComponent(name)
    } catch {
      /* 保持原名（百分号非编码场景） */
    }
    name = name.replace(/[\\/]/g, '_').trim()
    if (!name) continue
    entries.push({ name, size })
  }
  return entries.length ? entries : null
}

/**
 * ed2k 链接 → 合成 FileTreeColumn。单文件 = 根即该文件；多文件 = 目录包裹。
 * rootName 供多文件目录命名（调用方传资源标题）；无法解析返回 null
 */
export function synthesizeEd2kFileTree(url: string, rootName?: string): FileTreeColumn | null {
  const entries = parseEd2kFiles(url)
  if (!entries) return null
  const totalSize = entries.reduce((s, e) => s + e.size, 0)
  let tree: FileTreeNode
  if (entries.length === 1) {
    tree = { name: entries[0].name, type: 'file', size: entries[0].size }
  } else {
    tree = {
      name: rootName?.trim() || '电驴资源',
      type: 'dir',
      children: entries.map((e) => ({ name: e.name, type: 'file' as const, size: e.size }))
    }
  }
  return {
    version: 1,
    tree,
    fileCount: entries.length,
    totalSize,
    probedAt: new Date().toISOString(),
    truncated: false
  }
}
